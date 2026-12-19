import { CONSTRAINTS } from "./core.mjs";
import { createService, HttpError } from "./service.mjs";

/** Create an in-memory SessionStore with version checks and TTL pruning. */
export function createMemoryStore({
  now = () => Math.floor(Date.now() / 1000),
} = {}) {
  const sessions = new Map();

  const pruneExpired = (nowSeconds) => {
    for (const [id, entry] of sessions.entries()) {
      if (entry.state?.expiresAt && entry.state.expiresAt <= nowSeconds) {
        sessions.delete(id);
      }
    }
  };

  return {
    async read(sessionId) {
      const savedSession = sessions.get(sessionId);
      if (!savedSession) return {};
      return {
        state: structuredClone(savedSession.state),
        version: savedSession.version,
      };
    },

    async put(sessionId, state, expectedVersion) {
      if (sessions.size >= 100) {
        pruneExpired(now());
      }

      const savedSession = sessions.get(sessionId);
      const isNewSession = expectedVersion === -1;

      if (isNewSession && savedSession) {
        throw new HttpError(409, "Session already exists");
      }
      if (!isNewSession && savedSession?.version !== expectedVersion) {
        throw new HttpError(
          409,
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

/** Create a DynamoDB SessionStore using strongly consistent reads and version locks. */
export async function createDynamoStore(tableName) {
  const [{ DynamoDBClient }, { DynamoDBDocumentClient, GetCommand, PutCommand }] =
    await Promise.all([
      import("@aws-sdk/client-dynamodb"),
      import("@aws-sdk/lib-dynamodb"),
    ]);

  const dynamoClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

  return {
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
              expiresAt: state.expiresAt,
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
          throw new HttpError(
            409,
            "Session changed concurrently; refresh and try again",
          );
        }
        throw error;
      }
    },
  };
}

const ACTION_BY_PATH = {
  "/supplies": "supply",
  "/requests": "request",
  "/requests/increase": "increaseRequest",
  "/volunteers": "volunteer",
  "/reserve": "reserve",
  "/plan": "plan",
  "/accept": "accept",
  "/pickup": "pickup",
  "/deliver": "deliver",
  "/cancel": "cancel",
};

function buildCorsHeaders(event) {
  const requestedOrigin = event.headers?.origin || event.headers?.Origin;
  const configuredOrigins = (process.env.ALLOWED_ORIGIN || "*")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  const headers = {
    "content-type": "application/json",
    "cache-control": "no-store",
    "access-control-allow-headers": "content-type,x-session-id",
    "access-control-allow-methods": "GET,POST,OPTIONS",
    vary: "origin",
  };

  if (configuredOrigins.includes("*")) {
    headers["access-control-allow-origin"] = "*";
  } else if (requestedOrigin && configuredOrigins.includes(requestedOrigin)) {
    headers["access-control-allow-origin"] = requestedOrigin;
  }

  return headers;
}

function parseEventBody(event) {
  if (event.body === undefined || event.body === null || event.body === "") {
    return {};
  }

  let parsed = event.body;
  if (typeof event.body === "string") {
    const raw = event.isBase64Encoded
      ? Buffer.from(event.body, "base64").toString("utf8")
      : event.body;
    if (Buffer.byteLength(raw, "utf8") > CONSTRAINTS.maxBodyBytes) {
      throw new HttpError(413, "Request body too large");
    }
    parsed = raw.trim() ? JSON.parse(raw) : {};
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "Request body must be a JSON object");
  }
  return parsed;
}

/** Create an API Gateway / local HTTP handler bound to a WarmRoute service instance. */
export function createHandler(service) {
  return async (event) => {
    const method =
      event.requestContext?.http?.method || event.httpMethod || "GET";
    const rawPath = event.rawPath || event.path || "/";
    const pathWithoutQuery = rawPath.split("?")[0];
    const path = pathWithoutQuery.startsWith("/api/")
      ? pathWithoutQuery.slice(4)
      : pathWithoutQuery;
    const responseHeaders = buildCorsHeaders(event);

    if (method === "OPTIONS") {
      return { statusCode: 204, headers: responseHeaders, body: "" };
    }

    try {
      const sessionId =
        event.headers?.["x-session-id"] || event.headers?.["X-Session-Id"];

      if (method === "GET" && path === "/health") {
        return {
          statusCode: 200,
          headers: responseHeaders,
          body: JSON.stringify({ ok: true }),
        };
      }

      if (method === "GET" && path === "/dashboard") {
        const result = await service.dashboard(sessionId);
        return {
          statusCode: 200,
          headers: responseHeaders,
          body: JSON.stringify(result),
        };
      }

      if (method !== "POST") {
        throw new HttpError(404, "Route not found");
      }

      const body = parseEventBody(event);

      if (path === "/session") {
        const fixtureName = body.fixture || body.seed || "empty";
        const result = await service.createSession(fixtureName);
        return {
          statusCode: 201,
          headers: responseHeaders,
          body: JSON.stringify(result),
        };
      }

      if (path === "/route") {
        const result = await service.route(sessionId, body);
        return {
          statusCode: 200,
          headers: responseHeaders,
          body: JSON.stringify(result),
        };
      }

      const action = ACTION_BY_PATH[path];
      if (!action) {
        throw new HttpError(404, "Route not found");
      }

      const result = await service.execute(sessionId, action, body);
      return {
        statusCode: 200,
        headers: responseHeaders,
        body: JSON.stringify(result),
      };
    } catch (error) {
      const isJsonError = error instanceof SyntaxError;
      const statusCode = isJsonError ? 400 : error.status || 500;
      let errorMessage = "Internal server error";
      if (isJsonError) {
        errorMessage = "Request body must contain valid JSON";
      } else if (error.status) {
        errorMessage = error.message;
      } else {
        console.error("WarmRoute request failed", error.name, error.message);
      }
      return {
        statusCode,
        headers: responseHeaders,
        body: JSON.stringify({ error: errorMessage }),
      };
    }
  };
}

const defaultStore = process.env.TABLE_NAME
  ? await createDynamoStore(process.env.TABLE_NAME)
  : createMemoryStore();
const defaultService = createService(defaultStore);

export const handle = createHandler(defaultService);
export const handler = handle;
