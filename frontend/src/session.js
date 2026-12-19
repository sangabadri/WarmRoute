const SESSION_KEY = "warmroute-session";
const DEFAULT_BASE_URL = "http://localhost:3000";

const REGISTER_PATH_BY_TYPE = {
  supply: "/supplies",
  request: "/requests",
  volunteer: "/volunteers",
};

const DELIVERY_PATH_BY_ACTION = {
  accept: "/accept",
  pickup: "/pickup",
  deliver: "/deliver",
  cancel: "/cancel",
};

/** Default HTTP transport adapter wrapping fetch with JSON & error normalization. */
export function createHttpTransport(baseUrl = DEFAULT_BASE_URL) {
  const normalizedBase = baseUrl.replace(/\/api\/?$/, "").replace(/\/$/, "");

  return async function send(path, { sessionId, body, signal } = {}) {
    const response = await fetch(`${normalizedBase}/api${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(sessionId ? { "x-session-id": sessionId } : {}),
        ...(globalThis.localStorage?.getItem("warmroute-token")
          ? { authorization: `Bearer ${globalThis.localStorage.getItem("warmroute-token")}` }
          : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal,
    });

    if (response.status === 204) return {};

    const contentType = response.headers.get("content-type") || "";
    const payload = contentType.includes("application/json")
      ? await response.json()
      : { error: (await response.text()).slice(0, 160) || "Unexpected response" };

    if (!response.ok) {
      const error = new Error(payload.error || "Request failed");
      error.status = response.status;
      throw error;
    }

    return payload;
  };
}

function createEmptyBusy() {
  return {
    session: false,
    replanning: false,
    reserving: false,
    registering: new Set(),
    increasing: new Set(),
    acting: new Map(),
    loadingRoute: new Set(),
  };
}

function deriveBusy(counts, actingById) {
  const busy = createEmptyBusy();
  for (const key of counts.keys()) {
    if (key === "refresh" || key.startsWith("fixture:")) busy.session = true;
    else if (key === "replan") busy.replanning = true;
    else if (key === "reserve") busy.reserving = true;
    else if (key.startsWith("register:")) busy.registering.add(key.slice(9));
    else if (key.startsWith("increase:")) busy.increasing.add(key.slice(9));
    else if (key.startsWith("route:")) busy.loadingRoute.add(key.slice(6));
    else if (key.startsWith("act:")) {
      const id = key.slice(4);
      const action = actingById.get(id);
      if (action) busy.acting.set(id, action);
    }
  }
  return busy;
}

/**
 * Framework-free deep session module owning HTTP calls, concurrency lanes,
 * retry action IDs, session expiry recovery, and structured busy state.
 */
export function createSessionClient({
  transport = createHttpTransport(DEFAULT_BASE_URL),
  storage = globalThis.localStorage,
  makeId = () => crypto.randomUUID(),
} = {}) {
  let sessionId = storage.getItem(SESSION_KEY);
  let data = null;
  let errorInfo = null;
  let routeState = null;
  let sessionGen = 0;
  let readAbort = null;
  let routeAbort = null;

  const listeners = new Set();
  const pendingCounts = new Map();
  const actingById = new Map();
  const retryActionIds = new Map();

  let snapshot = {
    sessionId,
    data,
    errorInfo,
    routeState,
    busy: createEmptyBusy(),
  };

  function emit() {
    snapshot = {
      sessionId,
      data,
      errorInfo,
      routeState,
      busy: deriveBusy(pendingCounts, actingById),
    };
    for (const listener of listeners) listener();
  }

  function setPending(key, active, actionLabel) {
    const next = (pendingCounts.get(key) || 0) + (active ? 1 : -1);
    if (next <= 0) {
      pendingCounts.delete(key);
      if (key.startsWith("act:")) actingById.delete(key.slice(4));
    } else {
      pendingCounts.set(key, next);
      if (key.startsWith("act:") && actionLabel) {
        actingById.set(key.slice(4), actionLabel);
      }
    }
    emit();
  }

  function startAbortable(lane) {
    if (lane === "read") {
      readAbort?.abort();
      readAbort = new AbortController();
      return readAbort.signal;
    }
    routeAbort?.abort();
    routeAbort = new AbortController();
    return routeAbort.signal;
  }

  function resetSession(nextSessionId) {
    sessionGen += 1;
    readAbort?.abort();
    routeAbort?.abort();
    readAbort = null;
    routeAbort = null;
    retryActionIds.clear();
    pendingCounts.clear();
    actingById.clear();
    sessionId = nextSessionId;
    routeState = null;
  }

  function applySession(nextSession) {
    storage.setItem(SESSION_KEY, nextSession.sessionId);
    resetSession(nextSession.sessionId);
    data = nextSession;
    errorInfo = null;
    emit();
  }

  function expireSession(message) {
    storage.removeItem(SESSION_KEY);
    resetSession(null);
    data = null;
    errorInfo = {
      status: 401,
      message: message || "Session expired. Start a new session to continue.",
    };
    emit();
  }

  function handleError(error, gen, expiredMessage) {
    if (error.name === "AbortError" || gen !== sessionGen) return;
    if (expiredMessage && error.status === 401) {
      expireSession(expiredMessage);
      return;
    }
    errorInfo = { status: error.status || 500, message: error.message };
    emit();
  }

  async function runRead(key, expiredMessage, task) {
    const signal = startAbortable("read");
    const gen = sessionGen;
    errorInfo = null;
    setPending(key, true);

    try {
      return await task(signal, gen);
    } catch (error) {
      handleError(error, gen, expiredMessage);
      return false;
    } finally {
      if (gen === sessionGen) setPending(key, false);
    }
  }

  async function runMutation(path, body, { key, useActionId = false, actionLabel } = {}) {
    const activeSessionId = sessionId;
    if (!activeSessionId) return false;

    const gen = sessionGen;
    errorInfo = null;
    setPending(key, true, actionLabel);

    let payload = body;
    if (useActionId) {
      let actionId = retryActionIds.get(key);
      if (!actionId) {
        actionId = makeId();
        retryActionIds.set(key, actionId);
      }
      payload = { ...body, actionId };
    }

    try {
      const response = await transport(path, {
        sessionId: activeSessionId,
        body: payload,
      });
      if (gen !== sessionGen) return false;
      if (useActionId) retryActionIds.delete(key);
      data = response.dashboard;
      emit();
      return true;
    } catch (error) {
      if (useActionId && gen === sessionGen && error.status >= 400 && error.status < 500) {
        retryActionIds.delete(key);
      }
      handleError(
        error,
        gen,
        "This session expired while saving. Start a new session to continue.",
      );
      return false;
    } finally {
      if (gen === sessionGen) setPending(key, false);
    }
  }

  const actions = {
    init() {
      if (data || readAbort) return;
      return actions.refresh();
    },

    loadFixture(fixtureName = "empty") {
      return runRead(`fixture:${fixtureName}`, null, async (signal, gen) => {
        const nextSession = await transport("/session", {
          body: { fixture: fixtureName },
          signal,
        });
        if (gen !== sessionGen) return false;
        applySession(nextSession);
        return true;
      });
    },

    refresh() {
      return runRead(
        "refresh",
        "Your previous demo session expired. Start a new session to continue.",
        async (signal, gen) => {
          if (!sessionId) {
            const nextSession = await transport("/session", {
              body: { fixture: "empty" },
              signal,
            });
            if (gen !== sessionGen) return false;
            applySession(nextSession);
            return true;
          }
          const nextData = await transport("/dashboard", { sessionId, signal });
          if (gen !== sessionGen) return false;
          data = nextData;
          emit();
          return true;
        },
      );
    },

    register(entityType, payload) {
      const path = REGISTER_PATH_BY_TYPE[entityType];
      if (!path) throw new Error(`Unknown entity type: ${entityType}`);
      return runMutation(path, payload, { key: `register:${entityType}` });
    },

    increaseRequest(requestId, payload) {
      return runMutation(
        "/requests/increase",
        { requestId, ...payload },
        { key: `increase:${requestId}` },
      );
    },

    setReserve(percent) {
      return runMutation("/reserve", { percent }, { key: "reserve" });
    },

    replan() {
      return runMutation("/plan", {}, { key: "replan" });
    },

    deliveryAction(action, recordId, volunteerId) {
      const path = DELIVERY_PATH_BY_ACTION[action];
      if (!path) throw new Error(`Unknown delivery action: ${action}`);
      const body =
        action === "accept"
          ? { offerId: recordId, volunteerId }
          : { deliveryId: recordId, volunteerId };
      return runMutation(path, body, {
        key: `act:${recordId}`,
        useActionId: true,
        actionLabel: action,
      });
    },

    async showRoute(recordId) {
      const activeSessionId = sessionId;
      if (!activeSessionId || !recordId) return;

      const signal = startAbortable("route");
      const gen = sessionGen;
      const key = `route:${recordId}`;
      setPending(key, true);

      try {
        const nextRoute = await transport("/route", {
          sessionId: activeSessionId,
          body: { id: recordId },
          signal,
        });
        if (gen !== sessionGen) return;
        routeState = nextRoute;
        emit();
      } catch (error) {
        handleError(
          error,
          gen,
          "This session expired. Start a new session to continue.",
        );
      } finally {
        if (gen === sessionGen) setPending(key, false);
      }
    },

    clearRoute() {
      if (!routeState) return;
      routeState = null;
      emit();
    },

    dispose() {
      readAbort?.abort();
      routeAbort?.abort();
      readAbort = null;
      routeAbort = null;
    },
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    actions,
  };
}
