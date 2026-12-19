import { randomUUID } from "node:crypto";
import {
  CONSTRAINTS,
  assertInvariants,
  computeProtectedUsed,
  eligibleCandidatesFor,
  evaluateVolunteerForOffer,
  pendingFor,
  planAllocations,
  routeMetrics,
  summarize,
} from "./core.mjs";
import { addSyntheticFixture } from "./fixtures.mjs";
import {
  HttpError,
  parseActionId,
  parseLocation,
  parseName,
  parsePositiveInt,
  parsePositiveNumber,
  parseReason,
  parseUrgency,
} from "./validation.mjs";

export { HttpError };

function recordAction(sessionState, actionId) {
  sessionState.actions.push(actionId);
  if (sessionState.actions.length > CONSTRAINTS.maxActionsLog) {
    sessionState.actions.splice(
      0,
      sessionState.actions.length - CONSTRAINTS.maxActionsLog,
    );
  }
}

function assertRecordCapacity(records, recordType) {
  if (records.length >= CONSTRAINTS.maxRecordsPerType) {
    throw new HttpError(400, `Maximum ${recordType} records reached`);
  }
}

function transitionDelivery(sessionState, body, spec) {
  const delivery = sessionState.deliveries.find(
    (candidate) => candidate.id === body.deliveryId,
  );
  if (!delivery) throw new HttpError(404, "Delivery not found");
  if (body.volunteerId !== delivery.volunteerId) {
    throw new HttpError(403, "This delivery belongs to another volunteer");
  }

  const actionId = parseActionId(body);
  if (sessionState.actions.includes(actionId)) {
    throw new HttpError(409, "Action already processed");
  }
  if (delivery.status !== spec.requiredStatus) {
    throw new HttpError(409, spec.invalidStatusMessage);
  }

  const supply = sessionState.supplies.find(
    (candidate) => candidate.id === delivery.supplyId,
  );
  const request = sessionState.requests.find(
    (candidate) => candidate.id === delivery.requestId,
  );
  const volunteer = sessionState.volunteers.find(
    (candidate) => candidate.id === delivery.volunteerId,
  );
  if (!supply || !request || !volunteer) {
    throw new HttpError(
      409,
      "Linked supply, request, or volunteer record is missing",
    );
  }

  spec.apply({ delivery, supply, request, volunteer });
  recordAction(sessionState, actionId);
  return delivery;
}

function toDashboardView(sessionId, state) {
  return {
    sessionId,
    supplies: state.supplies,
    requests: state.requests,
    volunteers: state.volunteers,
    deliveries: state.deliveries,
    proposals: state.proposals.map((proposal) => ({
      ...proposal,
      candidates: eligibleCandidatesFor(state, proposal),
    })),
    reservePercent: state.reservePercent,
    seed: state.seed,
    summary: summarize(state),
    constraints: CONSTRAINTS,
  };
}

const OPERATIONS = {
  supply(sessionState, body) {
    assertRecordCapacity(sessionState.supplies, "supply");
    const onHand = parsePositiveInt(body.quantity, "Quantity");
    const supply = {
      id: randomUUID(),
      name: parseName(body.name, "Collection point name"),
      location: parseLocation(body),
      createdAt: new Date().toISOString(),
      onHand,
      reserved: 0,
      protected: 0,
    };
    sessionState.supplies.push(supply);
    sessionState.reserveBasis += onHand;
    return supply;
  },

  request(sessionState, body) {
    assertRecordCapacity(sessionState.requests, "request");
    const request = {
      id: randomUUID(),
      name: parseName(body.name, "Shelter name"),
      location: parseLocation(body),
      createdAt: new Date().toISOString(),
      quantity: parsePositiveInt(body.quantity, "Quantity"),
      urgency: parseUrgency(body.urgency, "Normal"),
      reason: parseReason(body.reason),
      reserved: 0,
      inTransit: 0,
      delivered: 0,
    };
    sessionState.requests.push(request);
    return request;
  },

  increaseRequest(sessionState, body) {
    const requestId = body.requestId || body.id;
    const request = sessionState.requests.find(
      (candidate) => candidate.id === requestId,
    );
    if (!request) {
      throw new HttpError(404, "Request not found");
    }
    const addedQuantity = parsePositiveInt(body.quantity, "Increase");
    if (request.quantity + addedQuantity > CONSTRAINTS.maxQuantity) {
      throw new HttpError(
        400,
        `Total request quantity cannot exceed ${CONSTRAINTS.maxQuantity}`,
      );
    }
    request.urgency = parseUrgency(body.urgency, request.urgency);
    request.quantity += addedQuantity;
    request.updatedAt = new Date().toISOString();
    return request;
  },

  volunteer(sessionState, body) {
    assertRecordCapacity(sessionState.volunteers, "volunteer");
    const volunteer = {
      id: randomUUID(),
      name: parseName(body.name, "Volunteer name"),
      location: parseLocation(body),
      createdAt: new Date().toISOString(),
      capacity: parsePositiveInt(body.capacity, "Capacity"),
      radiusKm: parsePositiveNumber(body.radiusKm, "Service radius"),
      available: true,
    };
    sessionState.volunteers.push(volunteer);
    return volunteer;
  },

  reserve(sessionState, body) {
    const reservePercent = Number(body.percent);
    if (
      !Number.isInteger(reservePercent) ||
      reservePercent < 0 ||
      reservePercent > CONSTRAINTS.maxReservePercent
    ) {
      throw new HttpError(
        400,
        `Reserve percentage must be 0–${CONSTRAINTS.maxReservePercent}`,
      );
    }
    sessionState.reservePercent = reservePercent;
    return { reservePercent };
  },

  plan(sessionState) {
    return planAllocations(sessionState);
  },

  accept(sessionState, body) {
    if (sessionState.deliveries.length >= CONSTRAINTS.maxDeliveries) {
      throw new HttpError(400, "Maximum delivery records reached");
    }
    const actionId = parseActionId(body);
    if (sessionState.actions.includes(actionId)) {
      throw new HttpError(409, "Action already processed");
    }

    const proposal = sessionState.proposals.find(
      (candidate) => candidate.id === body.offerId,
    );
    if (!proposal) {
      throw new HttpError(409, "Offer is no longer available");
    }

    const volunteer = sessionState.volunteers.find(
      (candidate) => candidate.id === body.volunteerId,
    );
    if (!volunteer) {
      throw new HttpError(403, "Volunteer is not part of this session");
    }

    const request = sessionState.requests.find(
      (candidate) => candidate.id === proposal.requestId,
    );
    const supply = sessionState.supplies.find(
      (candidate) => candidate.id === proposal.supplyId,
    );
    const evaluation = evaluateVolunteerForOffer(
      volunteer,
      proposal.pickup,
      proposal.dropoff,
      proposal.quantity,
    );
    if (
      !evaluation.available ||
      !request ||
      !supply ||
      pendingFor(request) < proposal.quantity ||
      (supply.onHand - supply.reserved - supply.protected < proposal.quantity &&
        proposal.priority !== "Critical") ||
      supply.onHand - supply.reserved < proposal.quantity
    ) {
      throw new HttpError(409, "Offer is no longer feasible");
    }
    if (!evaluation.eligible) {
      throw new HttpError(
        403,
        "Volunteer capacity or service radius does not fit this offer",
      );
    }

    const protectedStockUsed = computeProtectedUsed(
      supply,
      proposal.priority,
      proposal.quantity,
    );
    supply.protected -= protectedStockUsed;
    supply.reserved += proposal.quantity;
    request.reserved += proposal.quantity;
    volunteer.available = false;

    const delivery = {
      id: randomUUID(),
      offerId: proposal.id,
      supplyId: proposal.supplyId,
      requestId: proposal.requestId,
      volunteerId: volunteer.id,
      quantity: proposal.quantity,
      priority: proposal.priority,
      pickup: proposal.pickup,
      dropoff: proposal.dropoff,
      ...routeMetrics(evaluation.estimatedDistanceKm),
      protectedUsed: protectedStockUsed,
      status: "Accepted",
      actionId,
      createdAt: new Date().toISOString(),
    };
    recordAction(sessionState, actionId);
    sessionState.deliveries.push(delivery);
    sessionState.proposals = sessionState.proposals.filter(
      (candidate) => candidate.id !== proposal.id,
    );
    return delivery;
  },

  pickup(sessionState, body) {
    return transitionDelivery(sessionState, body, {
      requiredStatus: "Accepted",
      invalidStatusMessage: "Only accepted deliveries can be picked up",
      apply({ delivery, supply, request }) {
        supply.onHand -= delivery.quantity;
        supply.reserved -= delivery.quantity;
        request.reserved -= delivery.quantity;
        request.inTransit += delivery.quantity;
        delivery.status = "Picked Up";
      },
    });
  },

  deliver(sessionState, body) {
    return transitionDelivery(sessionState, body, {
      requiredStatus: "Picked Up",
      invalidStatusMessage: "Only picked-up deliveries can be delivered",
      apply({ delivery, request, volunteer }) {
        request.inTransit -= delivery.quantity;
        request.delivered += delivery.quantity;
        delivery.status = "Delivered";
        volunteer.available = true;
      },
    });
  },

  cancel(sessionState, body) {
    return transitionDelivery(sessionState, body, {
      requiredStatus: "Accepted",
      invalidStatusMessage: "Cancellation is allowed only before pickup",
      apply({ delivery, supply, request, volunteer }) {
        supply.reserved -= delivery.quantity;
        request.reserved -= delivery.quantity;
        volunteer.available = true;
        delivery.status = "Cancelled";
      },
    });
  },
};

export function createService(store, options = {}) {
  const {
    roadRoute = null,
    now = () => Math.floor(Date.now() / 1000),
  } = options;

  const findLiveSession = async (sessionId) => {
    if (!sessionId || !/^[\w-]{8,100}$/.test(sessionId)) {
      throw new HttpError(401, "A valid session ID is required");
    }
    const savedSession = await store.read(sessionId);
    if (!savedSession.state) {
      throw new HttpError(401, "Unknown session");
    }
    if (
      savedSession.state.expiresAt &&
      savedSession.state.expiresAt <= now()
    ) {
      throw new HttpError(401, "Session expired");
    }
    return savedSession;
  };

  const save = async (sessionId, state, version) => {
    assertInvariants(state);
    if (
      Buffer.byteLength(JSON.stringify(state)) > CONSTRAINTS.maxSessionBytes
    ) {
      throw new HttpError(413, "Session exceeds 200 KB");
    }
    await store.put(sessionId, state, version);
  };

  return {
    async createSession(fixtureName = "empty") {
      const sessionId = randomUUID();
      const state = {
        supplies: [],
        requests: [],
        volunteers: [],
        deliveries: [],
        proposals: [],
        reservePercent: 20,
        reserveBasis: 0,
        actions: [],
        seed: fixtureName,
        expiresAt: now() + 24 * 60 * 60,
      };

      addSyntheticFixture(state, fixtureName);
      planAllocations(state);
      await save(sessionId, state, -1);

      return toDashboardView(sessionId, state);
    },

    async dashboard(sessionId) {
      const { state } = await findLiveSession(sessionId);
      return toDashboardView(sessionId, state);
    },

    async route(sessionId, body = {}) {
      const { state } = await findLiveSession(sessionId);
      const targetId = body.id || body.deliveryId || body.offerId;
      const record =
        state.deliveries.find((candidate) => candidate.id === targetId) ||
        state.proposals.find((candidate) => candidate.id === targetId);
      if (!record) {
        throw new HttpError(404, "Delivery or offer not found");
      }

      const volunteer = state.volunteers.find(
        (candidate) => candidate.id === record.volunteerId,
      );
      const supply = state.supplies.find(
        (candidate) => candidate.id === record.supplyId,
      );
      const request = state.requests.find(
        (candidate) => candidate.id === record.requestId,
      );
      if (!volunteer || !supply || !request) {
        throw new HttpError(404, "Route endpoints not found");
      }

      if (roadRoute) {
        try {
          const road = await roadRoute(
            volunteer.location,
            supply.location,
            request.location,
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
        points: [volunteer.location, supply.location, request.location],
      };
    },

    async execute(sessionId, action, body = {}) {
      const handler = OPERATIONS[action];
      if (!handler) {
        throw new HttpError(404, "Unknown operation");
      }

      const { state: sessionState, version } = await findLiveSession(sessionId);
      const nextState = structuredClone(sessionState);
      const result = handler(nextState, body);
      if (action !== "plan") {
        planAllocations(nextState);
      }
      await save(sessionId, nextState, version);

      return {
        result,
        summary: summarize(nextState),
        dashboard: toDashboardView(sessionId, nextState),
      };
    },
  };
}
