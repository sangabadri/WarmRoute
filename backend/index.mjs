import { createService, HttpError } from "./service.mjs";

let dynamoClient;

if (process.env.TABLE_NAME) {
  const [{ DynamoDBClient }, { DynamoDBDocumentClient }] = await Promise.all([
    import("@aws-sdk/client-dynamodb"),
    import("@aws-sdk/lib-dynamodb"),
  ]);

  dynamoClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));
}

const localSessions = new Map();

// The service uses this small interface for both local memory and DynamoDB.
// The expected version protects each session against simultaneous updates.
const store = process.env.TABLE_NAME
  ? {
      async read(sessionId) {
        const { GetCommand } = await import("@aws-sdk/lib-dynamodb");
        const result = await dynamoClient.send(
          new GetCommand({
            TableName: process.env.TABLE_NAME,
            Key: { sessionId },
          }),
        );

        if (!result.Item) return {};

        return {
          state: result.Item.state,
          version: result.Item.version,
        };
      },

      async put(sessionId, state, expectedVersion) {
        const { PutCommand } = await import("@aws-sdk/lib-dynamodb");
        const isNewSession = expectedVersion === -1;
        const nextVersion = expectedVersion + 1;

        try {
          await dynamoClient.send(
            new PutCommand({
              TableName: process.env.TABLE_NAME,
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
    }
  : {
      async read(sessionId) {
        const savedSession = localSessions.get(sessionId);
        if (!savedSession) return {};

        return {
          state: structuredClone(savedSession.state),
          version: savedSession.version,
        };
      },

      async put(sessionId, state, expectedVersion) {
        const savedSession = localSessions.get(sessionId);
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

        localSessions.set(sessionId, {
          state: structuredClone(state),
          version: expectedVersion + 1,
        });
      },
    };

const service = createService(store);

const actionByPath = {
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

/** Handle both API Gateway HTTP API events and requests from the local server. */
export async function handle(event) {
  const method =
    event.requestContext?.http?.method || event.httpMethod || "GET";
  const rawPath = event.rawPath || event.path || "/";
  const path = rawPath.startsWith("/api/") ? rawPath.slice(4) : rawPath;
  const requestedOrigin = event.headers?.origin || event.headers?.Origin;
  const allowedOrigin = process.env.ALLOWED_ORIGIN || "*";
  const responseHeaders = {
    "content-type": "application/json",
    "access-control-allow-origin":
      allowedOrigin === "*"
        ? "*"
        : requestedOrigin === allowedOrigin
          ? allowedOrigin
          : "null",
    "access-control-allow-headers": "content-type,x-session-id",
    "access-control-allow-methods": "GET,POST,OPTIONS",
    vary: "origin",
  };

  if (method === "OPTIONS") {
    return { statusCode: 204, headers: responseHeaders, body: "" };
  }

  try {
    const body =
      typeof event.body === "string"
        ? JSON.parse(event.body || "{}")
        : event.body || {};
    const sessionId =
      event.headers?.["x-session-id"] || event.headers?.["X-Session-Id"];

    if (method === "GET" && path === "/health") {
      return {
        statusCode: 200,
        headers: responseHeaders,
        body: JSON.stringify({ ok: true }),
      };
    }

    if (method === "POST" && path === "/session") {
      const fixtureName = body.fixture || body.seed || "empty";
      const result = await service.createSession(fixtureName);
      return {
        statusCode: 201,
        headers: responseHeaders,
        body: JSON.stringify(result),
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

    const action = actionByPath[path];
    if (method !== "POST" || !action) {
      throw new HttpError(404, "Route not found");
    }

    const result = await service.execute(sessionId, action, body);
    return {
      statusCode: 200,
      headers: responseHeaders,
      body: JSON.stringify(result),
    };
  } catch (error) {
    const statusCode = error instanceof SyntaxError ? 400 : error.status || 500;

    console.error("WarmRoute request failed", error.message);

    return {
      statusCode,
      headers: responseHeaders,
      body: JSON.stringify({
        error:
          error instanceof SyntaxError
            ? "Request body must contain valid JSON"
            : error.message || "Internal server error",
      }),
    };
  }
}

export const handler = async (event) => handle(event);
