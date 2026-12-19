const base = (
  import.meta.env.VITE_API_BASE_URL ||
  import.meta.env.VITE_API_URL ||
  "http://localhost:3000"
).replace(/\/$/, "");

/**
 * Send a JSON request to the WarmRoute API with consistent session headers,
 * cancellation support, and safe non-JSON error handling.
 */
export async function api(path, { sessionId, body, signal } = {}) {
  const response = await fetch(`${base}/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(sessionId ? { "x-session-id": sessionId } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal,
  });

  if (response.status === 204) return {};

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : { error: (await response.text()).slice(0, 160) || "Unexpected response" };

  if (!response.ok) {
    const error = new Error(data.error || "Request failed");
    error.status = response.status;
    throw error;
  }

  return data;
}
