const base = import.meta.env.VITE_API_BASE_URL || "http://localhost:3000";

// All frontend requests pass through this function so session headers,
// JSON encoding, and backend errors are handled consistently.
export async function api(path, { sessionId, body } = {}) {
  const response = await fetch(`${base}/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "content-type": "application/json",
      ...(sessionId ? { "x-session-id": sessionId } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = response.status === 204 ? {} : await response.json();
  if (!response.ok) {
    const error = new Error(data.error || "Request failed");
    error.status = response.status;
    throw error;
  }
  return data;
}
