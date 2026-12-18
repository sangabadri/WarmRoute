import { useCallback, useEffect, useState } from "react";
import { api } from "../services/api";
export function useDashboard() {
  // Keep the demo session ID in the browser so refreshes return to the same data.
  const [sessionId, setSession] = useState(
    localStorage.getItem("warmroute-session"),
  );
  const [data, setData] = useState(null),
    [error, setError] = useState("");

  const loadFixture = useCallback(async (fixtureName) => {
    try {
      setError("");
      const session = await api("/session", {
        body: { fixture: fixtureName },
      });

      localStorage.setItem("warmroute-session", session.sessionId);
      setSession(session.sessionId);
      setData(session);
    } catch (requestError) {
      setError(requestError.message);
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      setError("");
      if (!sessionId) {
        // First visit: ask the backend for a new, empty session.
        const session = await api("/session", {
          body: { fixture: "empty" },
        });
        localStorage.setItem("warmroute-session", session.sessionId);
        setSession(session.sessionId);
        setData(session);
        return;
      }
      setData(await api("/dashboard", { sessionId }));
    } catch (e) {
      setError(e.message);
    }
  }, [sessionId]);
  useEffect(() => {
    refresh();
  }, [refresh]);
  const mutate = async (path, body) => {
    try {
      await api(path, { sessionId, body });
      // Always reload canonical data from the backend after a successful change.
      await refresh();
      return true;
    } catch (e) {
      setError(
        e.status === 409
          ? "Another update changed this session. Refresh and try again."
          : e.message,
      );
      return false;
    }
  };
  return { sessionId, data, error, refresh, mutate, loadFixture };
}
