import { randomUUID } from "node:crypto";
import {
  assertInvariants,
  distanceKm,
  planAllocations,
  rebalanceReserve,
  summarize,
  pendingFor,
} from "./core.mjs";
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function createService(store) {
  // Every state change follows read → edit → invariant check → versioned save.
  // The store rejects a save if another request changed this session meanwhile.
  const save = async (sessionId, state, version) => {
    assertInvariants(state);
    if (JSON.stringify(state).length > 200000)
      throw new HttpError(413, "Session exceeds 200 KB");
    await store.put(sessionId, state, version);
  };
  const mutate = async (sessionId, updateState) => {
    if (!sessionId || !/^[\w-]{8,100}$/.test(sessionId)) {
      throw new HttpError(401, "A valid session ID is required");
    }

    const { state, version } = await findLiveSession(sessionId);
    const result = await updateState(state);
    assertInvariants(state);
    await save(sessionId, state, version);
    return result;
  };
  const createLocatedRecord = (records, body, recordType) => {
    if (records.length >= 30)
      throw new HttpError(400, `Maximum ${recordType} records reached`);
    const name = String(body.name || "").trim();
    const quantity = Number(body.quantity);
    if (!name || !Number.isFinite(quantity) || quantity <= 0)
      throw new HttpError(400, "Name and a positive quantity are required");
    const loc = {
      lat: Number(body.location?.lat ?? body.lat),
      lng: Number(body.location?.lng ?? body.lng),
    };
    if (
      !Number.isFinite(loc.lat) ||
      loc.lat < -90 ||
      loc.lat > 90 ||
      !Number.isFinite(loc.lng) ||
      loc.lng < -180 ||
      loc.lng > 180
    )
      throw new HttpError(400, "Valid map coordinates are required");
    return {
      ...body,
      id: randomUUID(),
      name,
      location: loc,
      createdAt: new Date().toISOString(),
    };
  };

  const findLiveSession = async (sessionId) => {
    const savedSession = await store.read(sessionId);
    if (!savedSession.state) {
      throw new HttpError(401, "Unknown session");
    }

    if (
      savedSession.state.expiresAt &&
      savedSession.state.expiresAt <= Math.floor(Date.now() / 1000)
    ) {
      throw new HttpError(401, "Session expired");
    }

    return savedSession;
  };

  const addSyntheticFixture = (state, fixtureName) => {
    const addSupply = (name, quantity, lat, lng) => {
      state.supplies.push({
        id: randomUUID(),
        name,
        location: { lat, lng },
        createdAt: new Date().toISOString(),
        onHand: quantity,
        reserved: 0,
        protected: 0,
      });
      state.reserveBasis += quantity;
    };

    const addRequest = (name, quantity, urgency, lat, lng, reason) => {
      state.requests.push({
        id: randomUUID(),
        name,
        location: { lat, lng },
        createdAt: new Date().toISOString(),
        quantity,
        urgency,
        reason,
        reserved: 0,
        inTransit: 0,
        delivered: 0,
      });
    };

    const addVolunteer = (name, capacity, lat, lng) => {
      state.volunteers.push({
        id: randomUUID(),
        name,
        location: { lat, lng },
        createdAt: new Date().toISOString(),
        capacity,
        radiusKm: 100,
        available: true,
      });
    };

    if (fixtureName === "empty") return;

    if (fixtureName === "shortage") {
      addSupply("Central blanket depot", 60, 19.076, 72.8777);
      addRequest(
        "Critical shelter",
        40,
        "Critical",
        19.086,
        72.8877,
        "Cold-weather emergency",
      );
      addRequest(
        "High-priority shelter",
        60,
        "High",
        19.096,
        72.8977,
        "Increased overnight demand",
      );
      addVolunteer("Large-capacity volunteer", 60, 19.076, 72.8777);
      addVolunteer("Competing volunteer", 60, 19.076, 72.8777);
      addVolunteer("Third volunteer", 20, 19.076, 72.8777);
      return;
    }

    if (fixtureName === "surplus") {
      addSupply("Community blanket depot", 150, 17.385, 78.4867);
      addRequest(
        "Community shelter",
        100,
        "Normal",
        17.395,
        78.4967,
        "Winter stock request",
      );
      addVolunteer("Community volunteer", 100, 17.385, 78.4867);
      return;
    }

    throw new HttpError(400, "Fixture must be empty, shortage, or surplus");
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
        expiresAt: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
      };

      addSyntheticFixture(state, fixtureName);
      planAllocations(state);
      await store.put(sessionId, state, -1);

      return {
        sessionId,
        ...state,
        summary: summarize(state),
      };
    },
    async dashboard(sessionId) {
      const { state } = await findLiveSession(sessionId);
      return { ...state, summary: summarize(state) };
    },
    async execute(sessionId, action, body = {}) {
      return mutate(sessionId, async (sessionState) => {
        let result;
        if (action === "supply") {
          const supply = createLocatedRecord(
            sessionState.supplies,
            body,
            "supply",
          );
          Object.assign(supply, {
            onHand: Number(body.quantity),
            reserved: 0,
            protected: 0,
          });
          sessionState.supplies.push(supply);
          sessionState.reserveBasis += supply.onHand;
        } else if (action === "request") {
          const request = createLocatedRecord(
            sessionState.requests,
            body,
            "request",
          );
          Object.assign(request, {
            quantity: Number(body.quantity),
            urgency: ["Critical", "High", "Normal"].includes(body.urgency)
              ? body.urgency
              : "Normal",
            reason: body.reason || "",
            reserved: 0,
            inTransit: 0,
            delivered: 0,
          });
          sessionState.requests.push(request);
        } else if (action === "increaseRequest") {
          const requestId = body.requestId || body.id;
          const request = sessionState.requests.find(
            (candidate) => candidate.id === requestId,
          );
          const addedQuantity = Number(body.quantity);

          if (!request) {
            throw new HttpError(404, "Request not found");
          }
          if (!Number.isInteger(addedQuantity) || addedQuantity <= 0) {
            throw new HttpError(
              400,
              "Increase must be a positive whole number",
            );
          }
          if (
            body.urgency &&
            !["Critical", "High", "Normal"].includes(body.urgency)
          ) {
            throw new HttpError(
              400,
              "Urgency must be Critical, High, or Normal",
            );
          }

          request.quantity += addedQuantity;
          if (body.urgency) request.urgency = body.urgency;
          request.updatedAt = new Date().toISOString();
          result = request;
        } else if (action === "volunteer") {
          if (sessionState.volunteers.length >= 30)
            throw new HttpError(400, "Maximum volunteer records reached");
          const volunteer = createLocatedRecord(
            sessionState.volunteers,
            { ...body, quantity: Number(body.capacity) },
            "volunteer",
          );
          Object.assign(volunteer, {
            capacity: Number(body.capacity),
            radiusKm: Number(body.radiusKm),
            available: true,
          });
          if (
            !Number.isInteger(volunteer.capacity) ||
            volunteer.capacity <= 0 ||
            !Number.isFinite(volunteer.radiusKm) ||
            volunteer.radiusKm <= 0
          ) {
            throw new HttpError(400, "Capacity and radius must be positive");
          }
          sessionState.volunteers.push(volunteer);
        } else if (action === "reserve") {
          const reservePercent = Number(body.percent);
          if (
            !Number.isInteger(reservePercent) ||
            reservePercent < 0 ||
            reservePercent > 30
          )
            throw new HttpError(400, "Reserve percentage must be 0–30");
          sessionState.reservePercent = reservePercent;
        } else if (action === "plan") {
          result = planAllocations(sessionState);
        } else if (action === "accept") {
          if (sessionState.deliveries.length >= 60)
            throw new HttpError(400, "Maximum delivery records reached");
          if (typeof body.actionId !== "string" || !body.actionId) {
            throw new HttpError(400, "A unique actionId is required");
          }
          if (sessionState.actions.includes(body.actionId))
            throw new HttpError(409, "Action already processed");
          const proposal = sessionState.proposals.find(
            (candidate) => candidate.id === body.offerId,
          );
          if (!proposal)
            throw new HttpError(409, "Offer is no longer available");

          const volunteer = sessionState.volunteers.find(
            (candidate) => candidate.id === body.volunteerId,
          );
          const request = sessionState.requests.find(
            (candidate) => candidate.id === proposal.requestId,
          );
          const supply = sessionState.supplies.find(
            (candidate) => candidate.id === proposal.supplyId,
          );
          if (!volunteer) {
            throw new HttpError(403, "Volunteer is not part of this session");
          }
          if (
            !volunteer?.available ||
            !request ||
            !supply ||
            pendingFor(request) < proposal.quantity ||
            (supply.onHand - supply.reserved - supply.protected <
              proposal.quantity &&
              proposal.priority !== "Critical") ||
            supply.onHand - supply.reserved < proposal.quantity
          )
            throw new HttpError(409, "Offer is no longer feasible");

          const volunteerCanCompleteRoute =
            volunteer.capacity >= proposal.quantity &&
            distanceKm(volunteer.location, proposal.pickup) <=
              volunteer.radiusKm &&
            distanceKm(volunteer.location, proposal.dropoff) <=
              volunteer.radiusKm;
          if (!volunteerCanCompleteRoute) {
            throw new HttpError(
              403,
              "Volunteer capacity or service radius does not fit this offer",
            );
          }

          // An offer becomes a real commitment only after acceptance.
          // Use unprotected stock first, then consume only the reserve portion
          // needed by a Critical request.
          const freeStock = supply.onHand - supply.reserved - supply.protected;
          const protectedStockUsed = Math.max(0, proposal.quantity - freeStock);
          supply.protected -= protectedStockUsed;
          supply.reserved += proposal.quantity;
          request.reserved += proposal.quantity;
          volunteer.available = false;
          result = {
            ...proposal,
            volunteerId: volunteer.id,
            id: randomUUID(),
            status: "Accepted",
            actionId: body.actionId,
          };
          sessionState.actions.push(body.actionId);
          sessionState.deliveries.push(result);
          sessionState.proposals = sessionState.proposals.filter(
            (candidate) => candidate.id !== proposal.id,
          );
        } else if (["pickup", "deliver", "cancel"].includes(action)) {
          const delivery = sessionState.deliveries.find(
            (candidate) => candidate.id === body.deliveryId,
          );
          if (!delivery) throw new HttpError(404, "Delivery not found");
          if (body.volunteerId !== delivery.volunteerId) {
            throw new HttpError(
              403,
              "This delivery belongs to another volunteer",
            );
          }
          if (body.actionId && sessionState.actions.includes(body.actionId))
            throw new HttpError(409, "Action already processed");
          const supply = sessionState.supplies.find(
            (candidate) => candidate.id === delivery.supplyId,
          );
          const request = sessionState.requests.find(
            (candidate) => candidate.id === delivery.requestId,
          );
          const volunteer = sessionState.volunteers.find(
            (candidate) => candidate.id === delivery.volunteerId,
          );
          if (action === "pickup") {
            if (delivery.status !== "Accepted")
              throw new HttpError(
                409,
                "Only accepted deliveries can be picked up",
              );
            supply.onHand -= delivery.quantity;
            supply.reserved -= delivery.quantity;
            request.reserved -= delivery.quantity;
            request.inTransit += delivery.quantity;
            delivery.status = "Picked Up";
          }
          if (action === "deliver") {
            if (delivery.status !== "Picked Up")
              throw new HttpError(
                409,
                "Only picked-up deliveries can be delivered",
              );
            request.inTransit -= delivery.quantity;
            request.delivered += delivery.quantity;
            delivery.status = "Delivered";
            volunteer.available = true;
          }
          if (action === "cancel") {
            if (delivery.status !== "Accepted")
              throw new HttpError(
                409,
                "Cancellation is allowed only before pickup",
              );
            supply.reserved -= delivery.quantity;
            request.reserved -= delivery.quantity;
            volunteer.available = true;
            delivery.status = "Cancelled";
          }
          if (body.actionId) sessionState.actions.push(body.actionId);
        } else throw new HttpError(404, "Unknown operation");
        if (action !== "plan") planAllocations(sessionState);
        rebalanceReserve(sessionState);
        return { result, summary: summarize(sessionState) };
      });
    },
  };
}
