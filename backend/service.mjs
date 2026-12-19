import { randomUUID } from "node:crypto";
import {
  CONSTRAINTS,
  DomainError,
  applyOperation,
  assertInvariants,
  createSessionState,
  toDashboardView,
} from "./domain.mjs";

export function createService(store, options = {}) {
  const {
    roadRoute = null,
    now = () => Math.floor(Date.now() / 1000),
  } = options;

  const findLiveSession = async (sessionId) => {
    if (!sessionId || !/^[\w-]{8,100}$/.test(sessionId)) {
      throw new DomainError("unauthorized", "A valid session ID is required");
    }
    const savedSession = await store.read(sessionId);
    if (!savedSession.state) {
      throw new DomainError("unauthorized", "Unknown session");
    }
    if (savedSession.state.expiresAt && savedSession.state.expiresAt <= now()) {
      throw new DomainError("unauthorized", "Session expired");
    }
    return savedSession;
  };

  const save = async (sessionId, state, version) => {
    assertInvariants(state);
    if (Buffer.byteLength(JSON.stringify(state)) > CONSTRAINTS.maxSessionBytes) {
      throw new DomainError("payload_too_large", "Session exceeds 200 KB");
    }
    await store.put(sessionId, state, version);
  };

  async function createSharedSession() {
    const sessionId = process.env.SESSION_ID || "warmroute-network";
    const existing = await store.read(sessionId);
    if (existing.state && (!existing.state.expiresAt || existing.state.expiresAt > now())) {
      return toDashboardView(sessionId, existing.state);
    }
    const state = createSessionState("empty", now());
    // The shared coordination network is durable; only disposable demo
    // fixtures use the normal 24-hour session expiry.
    delete state.expiresAt;
    try {
      await save(sessionId, state, existing.state ? existing.version : -1);
    } catch (error) {
      if (error.code !== "conflict") throw error;
      const saved = await store.read(sessionId);
      if (!saved.state) throw error;
      return toDashboardView(sessionId, saved.state);
    }
    return toDashboardView(sessionId, state);
  }

  return {
    async createSession(fixtureName = "empty") {
      const sessionId = randomUUID();
      const state = createSessionState(fixtureName, now());
      await save(sessionId, state, -1);
      return toDashboardView(sessionId, state);
    },

    sharedSession: createSharedSession,

    async dashboard(sessionId) {
      const { state } = await findLiveSession(sessionId);
      return toDashboardView(sessionId, state);
    },

    async route(sessionId, body = {}) {
      const { state } = await findLiveSession(sessionId);
      const record =
        state.deliveries.find((candidate) => candidate.id === body.id) ||
        state.proposals.find((candidate) => candidate.id === body.id);
      if (!record) {
        throw new DomainError("not_found", "Delivery or offer not found");
      }

      const volunteer = state.volunteers.find(
        (candidate) => candidate.id === record.volunteerId,
      );
      if (!volunteer) {
        throw new DomainError("not_found", "Volunteer not found");
      }

      if (roadRoute) {
        try {
          const road = await roadRoute(
            volunteer.location,
            record.pickup,
            record.dropoff,
          );
          if (road?.points?.length) {
            return { id: record.id, ...road };
          }
        } catch (error) {
          console.warn("Road route unavailable:", error.name || error.message);
        }
      }

      return {
        id: record.id,
        mode: "schematic",
        distanceKm: record.distanceKm,
        etaMinutes: record.etaMinutes,
        points: [volunteer.location, record.pickup, record.dropoff],
      };
    },

    async execute(sessionId, action, body = {}) {
      const { state: sessionState, version } = await findLiveSession(sessionId);
      const nextState = structuredClone(sessionState);
      const result = applyOperation(nextState, action, body);
      await save(sessionId, nextState, version);

      return {
        result,
        dashboard: toDashboardView(sessionId, nextState),
      };
    },
  };
}
