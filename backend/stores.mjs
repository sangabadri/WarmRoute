import { DomainError } from "./domain.mjs";

const MEMORY_PRUNE_THRESHOLD = 100;
const DEFAULT_MAX_MEMORY_SESSIONS = 500;

/** Create an in-memory versioned SessionStore with TTL pruning and a live cap. */
export function createMemoryStore({
  now = () => Math.floor(Date.now() / 1000),
  maxSessions = DEFAULT_MAX_MEMORY_SESSIONS,
} = {}) {
  const sessions = new Map();
  const users = new Map();

  const pruneExpired = (nowSeconds) => {
    for (const [id, entry] of sessions.entries()) {
      if (entry.state.expiresAt && entry.state.expiresAt <= nowSeconds) {
        sessions.delete(id);
      }
    }
  };

  return {
    async readUser(email) {
      const user = users.get(email);
      return user ? structuredClone(user) : null;
    },

    async createUser(user) {
      if (users.has(user.email)) {
        throw new DomainError("conflict", "An account with this email already exists");
      }
      users.set(user.email, structuredClone(user));
    },

    async read(sessionId) {
      const savedSession = sessions.get(sessionId);
      if (!savedSession) return {};
      return {
        state: structuredClone(savedSession.state),
        version: savedSession.version,
      };
    },

    async put(sessionId, state, expectedVersion) {
      if (sessions.size >= MEMORY_PRUNE_THRESHOLD) {
        pruneExpired(now());
      }

      const savedSession = sessions.get(sessionId);
      const isNewSession = expectedVersion === -1;

      if (isNewSession && savedSession) {
        throw new DomainError("conflict", "Session already exists");
      }
      if (isNewSession && sessions.size >= maxSessions) {
        pruneExpired(now());
        if (sessions.size >= maxSessions) {
          throw new DomainError(
            "unavailable",
            "Too many active sessions; try again later",
          );
        }
      }
      if (!isNewSession && savedSession?.version !== expectedVersion) {
        throw new DomainError(
          "conflict",
          "Session changed concurrently; refresh and try again",
        );
      }

      sessions.set(sessionId, {
        state: structuredClone(state),
        version: expectedVersion + 1,
      });
    },
  };
}

/** Create a DynamoDB versioned SessionStore using strongly consistent reads and conditional writes. */
export async function createDynamoStore(tableName, adapterOverride = null) {
  let dynamoClient = adapterOverride?.client;
  let GetCommand = adapterOverride?.GetCommand;
  let PutCommand = adapterOverride?.PutCommand;

  if (!dynamoClient || !GetCommand || !PutCommand) {
    const [{ DynamoDBClient }, lib] = await Promise.all([
      import("@aws-sdk/client-dynamodb"),
      import("@aws-sdk/lib-dynamodb"),
    ]);
    dynamoClient ??= lib.DynamoDBDocumentClient.from(new DynamoDBClient({}));
    GetCommand ??= lib.GetCommand;
    PutCommand ??= lib.PutCommand;
  }

  return {
    async readUser(email) {
      const result = await dynamoClient.send(
        new GetCommand({
          TableName: tableName,
          Key: { sessionId: `user#${email}` },
          ConsistentRead: true,
        }),
      );
      return result.Item?.user || null;
    },

    async createUser(user) {
      try {
        await dynamoClient.send(
          new PutCommand({
            TableName: tableName,
            Item: { sessionId: `user#${user.email}`, user },
            ConditionExpression: "attribute_not_exists(sessionId)",
          }),
        );
      } catch (error) {
        if (error.name === "ConditionalCheckFailedException") {
          throw new DomainError("conflict", "An account with this email already exists");
        }
        throw error;
      }
    },

    async read(sessionId) {
      const result = await dynamoClient.send(
        new GetCommand({
          TableName: tableName,
          Key: { sessionId },
          ConsistentRead: true,
        }),
      );

      if (!result.Item) return {};
      return {
        state: result.Item.state,
        version: result.Item.version,
      };
    },

    async put(sessionId, state, expectedVersion) {
      const isNewSession = expectedVersion === -1;
      const nextVersion = expectedVersion + 1;

      try {
        await dynamoClient.send(
          new PutCommand({
            TableName: tableName,
            Item: {
              sessionId,
              state,
              version: nextVersion,
              ...(state.expiresAt ? { expiresAt: state.expiresAt } : {}),
            },
            ConditionExpression: isNewSession
              ? "attribute_not_exists(sessionId)"
              : "version = :expectedVersion",
            ...(isNewSession
              ? {}
              : {
                  ExpressionAttributeValues: {
                    ":expectedVersion": expectedVersion,
                  },
                }),
          }),
        );
      } catch (error) {
        if (error.name === "ConditionalCheckFailedException") {
          throw new DomainError(
            "conflict",
            "Session changed concurrently; refresh and try again",
          );
        }
        throw error;
      }
    },
  };
}
