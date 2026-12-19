import { CONSTRAINTS, DomainError } from "./domain.mjs";

const HTTP_STATUS_BY_CODE = {
  invalid_input: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  payload_too_large: 413,
  unavailable: 503,
};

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

function getHeader(event, name) {
  const headers = event.headers;
  if (!headers) return undefined;
  const target = name.toLowerCase();
  if (Object.hasOwn(headers, target)) return headers[target];
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

export function buildCorsHeaders(event, allowedOrigin = process.env.ALLOWED_ORIGIN) {
  const requestedOrigin = getHeader(event, "origin");
  const configuredOrigins = (allowedOrigin || "*")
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
      throw new DomainError("payload_too_large", "Request body too large");
    }
    parsed = raw.trim() ? JSON.parse(raw) : {};
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new DomainError("invalid_input", "Request body must be a JSON object");
  }
  return parsed;
}

/** Create an HTTP adapter translating gateway events into calls on `service`. */
export function createHandler(service, options = {}) {
  return async (event) => {
    const method =
      event.requestContext?.http?.method || event.httpMethod || "GET";
    const rawPath = event.rawPath || event.path || "/";
    const pathWithoutQuery = rawPath.split("?")[0];
    const path = pathWithoutQuery.startsWith("/api/")
      ? pathWithoutQuery.slice(4)
      : pathWithoutQuery;
    const responseHeaders = buildCorsHeaders(event, options.allowedOrigin);
    const respond = (statusCode, payload) => ({
      statusCode,
      headers: responseHeaders,
      body: JSON.stringify(payload),
    });

    if (method === "OPTIONS") {
      return { statusCode: 204, headers: responseHeaders, body: "" };
    }

    try {
      const sessionId = getHeader(event, "x-session-id");

      if (method === "GET" && path === "/health") {
        return respond(200, { ok: true });
      }

      if (method === "GET" && path === "/dashboard") {
        return respond(200, await service.dashboard(sessionId));
      }

      if (method !== "POST") {
        throw new DomainError("not_found", "Route not found");
      }

      const body = parseEventBody(event);

      if (path === "/session") {
        return respond(201, await service.createSession(body.fixture || "empty"));
      }

      if (path === "/route") {
        return respond(200, await service.route(sessionId, body));
      }

      const action = ACTION_BY_PATH[path];
      if (!action) {
        throw new DomainError("not_found", "Route not found");
      }

      return respond(200, await service.execute(sessionId, action, body));
    } catch (error) {
      if (error instanceof SyntaxError) {
        return respond(400, { error: "Request body must contain valid JSON" });
      }
      if (error instanceof DomainError) {
        return respond(HTTP_STATUS_BY_CODE[error.code] ?? 500, {
          error: error.message,
        });
      }
      console.error("WarmRoute request failed", error.name, error.message);
      return respond(500, { error: "Internal server error" });
    }
  };
}

/** Adapt a Node.js IncomingMessage/ServerResponse to a WarmRoute HTTP handler. */
export function createNodeListener(httpHandler, options = {}) {
  return async (req, res) => {
    const chunks = [];
    let totalBytes = 0;

    for await (const chunk of req) {
      totalBytes += chunk.length;
      if (totalBytes > CONSTRAINTS.maxBodyBytes) {
        res.writeHead(
          413,
          buildCorsHeaders({ headers: req.headers }, options.allowedOrigin),
        );
        res.end(JSON.stringify({ error: "Request body too large" }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    }

    const result = await httpHandler({
      rawPath: req.url,
      requestContext: { http: { method: req.method } },
      headers: req.headers,
      body: Buffer.concat(chunks).toString("utf8"),
    });
    res.writeHead(result.statusCode, result.headers);
    res.end(result.body);
  };
}
