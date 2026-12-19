import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../services/api";

const SESSION_KEY = "warmroute-session";

export function useDashboard() {
  const [sessionId, setSessionId] = useState(() =>
    localStorage.getItem(SESSION_KEY),
  );
  const [data, setData] = useState(null);
  const [errorInfo, setErrorInfo] = useState(null);
  const [pendingKey, setPendingKey] = useState(null);
  const [routeState, setRouteState] = useState(null);

  const requestGenRef = useRef(0);
  const abortRef = useRef(null);
  const skipNextEffectRef = useRef(false);
  const retryActionIdsRef = useRef(new Map());

  const startRequest = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    requestGenRef.current += 1;
    return { signal: controller.signal, gen: requestGenRef.current };
  }, []);

  const handleExpiredSession = useCallback((message) => {
    localStorage.removeItem(SESSION_KEY);
    skipNextEffectRef.current = true;
    retryActionIdsRef.current.clear();
    setSessionId(null);
    setData(null);
    setRouteState(null);
    setErrorInfo({
      status: 401,
      message: message || "Session expired. Start a new session to continue.",
    });
  }, []);

  const applySession = useCallback((session) => {
    localStorage.setItem(SESSION_KEY, session.sessionId);
    skipNextEffectRef.current = true;
    retryActionIdsRef.current.clear();
    setSessionId(session.sessionId);
    setData(session);
    setRouteState(null);
  }, []);

  const handleRequestError = useCallback(
    (requestError, gen, expiredMessage) => {
      if (requestError.name === "AbortError" || gen !== requestGenRef.current) {
        return;
      }
      if (expiredMessage && requestError.status === 401) {
        handleExpiredSession(expiredMessage);
        return;
      }
      setErrorInfo({
        status: requestError.status || 500,
        message: requestError.message,
      });
    },
    [handleExpiredSession],
  );

  const loadFixture = useCallback(
    async (fixtureName = "empty") => {
      const { signal, gen } = startRequest();
      setPendingKey(`fixture:${fixtureName}`);
      setErrorInfo(null);

      try {
        const session = await api("/session", {
          body: { fixture: fixtureName },
          signal,
        });
        if (gen !== requestGenRef.current) return false;

        applySession(session);
        return true;
      } catch (requestError) {
        handleRequestError(requestError, gen);
        return false;
      } finally {
        if (gen === requestGenRef.current) setPendingKey(null);
      }
    },
    [startRequest, applySession, handleRequestError],
  );

  const refresh = useCallback(async () => {
    const { signal, gen } = startRequest();
    setPendingKey("refresh");
    setErrorInfo(null);

    try {
      if (!sessionId) {
        const session = await api("/session", {
          body: { fixture: "empty" },
          signal,
        });
        if (gen !== requestGenRef.current) return false;

        applySession(session);
        return true;
      }

      const nextData = await api("/dashboard", { sessionId, signal });
      if (gen !== requestGenRef.current) return false;
      setData(nextData);
      return true;
    } catch (requestError) {
      handleRequestError(
        requestError,
        gen,
        "Your previous demo session expired. Start a new session to continue.",
      );
      return false;
    } finally {
      if (gen === requestGenRef.current) setPendingKey(null);
    }
  }, [sessionId, startRequest, applySession, handleRequestError]);

  useEffect(() => {
    if (skipNextEffectRef.current) {
      skipNextEffectRef.current = false;
      return;
    }
    refresh();
  }, [refresh]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const mutate = useCallback(
    async (path, body, { key = path, useActionId = false } = {}) => {
      if (!sessionId) return false;
      const { signal, gen } = startRequest();
      setErrorInfo(null);
      setPendingKey(key);

      let payload = body;
      if (useActionId) {
        let actionId = retryActionIdsRef.current.get(key);
        if (!actionId) {
          actionId = crypto.randomUUID();
          retryActionIdsRef.current.set(key, actionId);
        }
        payload = { ...body, actionId };
      }

      try {
        const response = await api(path, { sessionId, body: payload, signal });
        if (gen !== requestGenRef.current) return false;

        if (useActionId) retryActionIdsRef.current.delete(key);
        setData(response.dashboard);
        return true;
      } catch (requestError) {
        if (
          requestError.name !== "AbortError" &&
          gen === requestGenRef.current &&
          requestError.status === 409 &&
          useActionId
        ) {
          retryActionIdsRef.current.delete(key);
        }
        handleRequestError(
          requestError,
          gen,
          "This session expired while saving. Start a new session to continue.",
        );
        return false;
      } finally {
        if (gen === requestGenRef.current) setPendingKey(null);
      }
    },
    [sessionId, startRequest, handleRequestError],
  );

  const showRoute = useCallback(
    async (recordId) => {
      if (!sessionId || !recordId) return;
      const { signal, gen } = startRequest();
      setPendingKey(`route:${recordId}`);
      try {
        const nextRoute = await api("/route", {
          sessionId,
          body: { id: recordId },
          signal,
        });
        if (gen !== requestGenRef.current) return;
        setRouteState(nextRoute);
      } catch (requestError) {
        handleRequestError(
          requestError,
          gen,
          "This session expired. Start a new session to continue.",
        );
      } finally {
        if (gen === requestGenRef.current) setPendingKey(null);
      }
    },
    [sessionId, startRequest, handleRequestError],
  );

  const clearRoute = useCallback(() => setRouteState(null), []);

  return {
    sessionId,
    data,
    errorInfo,
    pendingKey,
    routeState,
    refresh,
    mutate,
    loadFixture,
    showRoute,
    clearRoute,
  };
}
