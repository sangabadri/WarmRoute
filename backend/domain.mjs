import { randomUUID } from "node:crypto";

export const PRIORITY = {
  Critical: 0,
  High: 1,
  Normal: 2,
};

export const CONSTRAINTS = {
  maxRecordsPerType: 30,
  maxDeliveries: 60,
  maxReservePercent: 30,
  maxActionsLog: 240,
  maxNameLength: 120,
  maxReasonLength: 280,
  maxQuantity: 100000,
  maxRadiusKm: 1000,
  maxBodyBytes: 12000,
  maxSessionBytes: 200000,
  assumedSpeedKmh: 25,
  urgencies: Object.keys(PRIORITY),
};

const ACTIVE_DELIVERY_STATUSES = new Set(["Accepted", "Picked Up"]);
const EARTH_RADIUS_KM = 6371;
const SESSION_TTL_SECONDS = 24 * 60 * 60;

export class DomainError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function parseName(value, label = "Name") {
  if (typeof value !== "string") {
    throw new DomainError("invalid_input", `${label} is required`);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > CONSTRAINTS.maxNameLength) {
    throw new DomainError(
      "invalid_input",
      `${label} must be between 1 and ${CONSTRAINTS.maxNameLength} characters`,
    );
  }
  return trimmed;
}

function parseReason(value) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") {
    throw new DomainError("invalid_input", "Reason must be text");
  }
  const trimmed = value.trim();
  if (trimmed.length > CONSTRAINTS.maxReasonLength) {
    throw new DomainError(
      "invalid_input",
      `Reason must be ${CONSTRAINTS.maxReasonLength} characters or fewer`,
    );
  }
  return trimmed;
}

function parseLocation(body) {
  const lat = Number(body.location?.lat ?? body.lat);
  const lng = Number(body.location?.lng ?? body.lng);
  if (
    !Number.isFinite(lat) ||
    lat < -90 ||
    lat > 90 ||
    !Number.isFinite(lng) ||
    lng < -180 ||
    lng > 180
  ) {
    throw new DomainError("invalid_input", "Valid map coordinates are required");
  }
  return { lat, lng };
}

function parseIntInRange(value, label, min, max) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new DomainError(
      "invalid_input",
      `${label} must be a whole number between ${min} and ${max}`,
    );
  }
  return number;
}

function parsePositiveInt(value, label = "Quantity") {
  return parseIntInRange(value, label, 1, CONSTRAINTS.maxQuantity);
}

function parsePositiveNumber(value, label = "Value", max = CONSTRAINTS.maxRadiusKm) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || number > max) {
    throw new DomainError(
      "invalid_input",
      `${label} must be a number between 0 and ${max}`,
    );
  }
  return number;
}

function parseUrgency(value, defaultUrgency = "Normal") {
  if (value === undefined || value === null || value === "") {
    return defaultUrgency;
  }
  if (typeof value !== "string" || !Object.hasOwn(PRIORITY, value)) {
    throw new DomainError(
      "invalid_input",
      `Urgency must be one of: ${CONSTRAINTS.urgencies.join(", ")}`,
    );
  }
  return value;
}

function parseActionId(body) {
  if (typeof body.actionId !== "string") {
    throw new DomainError("invalid_input", "A unique actionId is required");
  }
  const trimmed = body.actionId.trim();
  if (!trimmed || trimmed.length > CONSTRAINTS.maxNameLength) {
    throw new DomainError("invalid_input", "A unique actionId is required");
  }
  return trimmed;
}

function makeSupply({ name, location, onHand, createdAt }) {
  return {
    id: randomUUID(),
    name,
    location,
    createdAt,
    onHand,
    reserved: 0,
    protected: 0,
  };
}

function makeRequest({ name, location, quantity, urgency, reason, createdAt }) {
  return {
    id: randomUUID(),
    name,
    location,
    createdAt,
    quantity,
    urgency,
    reason,
    reserved: 0,
    inTransit: 0,
    delivered: 0,
  };
}

function makeVolunteer({ name, location, capacity, radiusKm, createdAt }) {
  return {
    id: randomUUID(),
    name,
    location,
    createdAt,
    capacity,
    radiusKm,
    available: true,
  };
}

function seedFixture(state, fixtureName, createdAt) {
  const addSupply = (name, onHand, lat, lng) => {
    state.supplies.push(makeSupply({ name, location: { lat, lng }, onHand, createdAt }));
    state.reserveBasis += onHand;
  };
  const addRequest = (name, quantity, urgency, lat, lng, reason) => {
    state.requests.push(
      makeRequest({ name, location: { lat, lng }, quantity, urgency, reason, createdAt }),
    );
  };
  const addVolunteer = (name, capacity, lat, lng) => {
    state.volunteers.push(
      makeVolunteer({ name, location: { lat, lng }, capacity, radiusKm: 100, createdAt }),
    );
  };

  if (fixtureName === "empty") return;

  if (fixtureName === "shortage") {
    const earlierCreatedAt = new Date(Date.parse(createdAt) - 60_000).toISOString();
    addSupply("Central blanket depot", 60, 19.076, 72.8777);
    state.requests.push(
      makeRequest({
        name: "High-priority shelter",
        location: { lat: 19.096, lng: 72.8977 },
        quantity: 60,
        urgency: "High",
        reason: "Increased overnight demand",
        createdAt: earlierCreatedAt,
      }),
    );
    addRequest("Critical shelter", 40, "Critical", 19.086, 72.8877, "Cold-weather emergency");
    addVolunteer("Large-capacity volunteer", 60, 19.076, 72.8777);
    addVolunteer("Competing volunteer", 60, 19.076, 72.8777);
    addVolunteer("Third volunteer", 20, 19.076, 72.8777);
    return;
  }

  if (fixtureName === "surplus") {
    addSupply("Community blanket depot", 150, 17.385, 78.4867);
    addRequest("Community shelter", 100, "Normal", 17.395, 78.4967, "Winter stock request");
    addVolunteer("Community volunteer", 100, 17.385, 78.4867);
    return;
  }

  throw new DomainError("invalid_input", "Fixture must be empty, shortage, or surplus");
}

/**
 * Estimate the straight-line distance between two map coordinates.
 * This does not calculate a road route.
 */
export function distanceKm(from, to) {
  const degreesToRadians = Math.PI / 180;
  const latitudeDifference = (to.lat - from.lat) * degreesToRadians;
  const longitudeDifference = (to.lng - from.lng) * degreesToRadians;

  const haversine =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(from.lat * degreesToRadians) *
      Math.cos(to.lat * degreesToRadians) *
      Math.sin(longitudeDifference / 2) ** 2;

  return (
    EARTH_RADIUS_KM *
    2 *
    Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine))
  );
}

/** Compute rounded straight-line distance and ETA minutes from km. */
export function routeMetrics(km) {
  return {
    distanceKm: Number(km.toFixed(1)),
    etaMinutes: Math.max(1, Math.ceil((km / CONSTRAINTS.assumedSpeedKmh) * 60)),
  };
}

/** Return request quantity that is not reserved, in transit, or delivered. */
export function pendingFor(request) {
  return request.quantity - request.reserved - request.inTransit - request.delivered;
}

function usableStockFor(available, protectedStock, allowProtected) {
  return allowProtected ? available : available - protectedStock;
}

function evaluateVolunteerForOffer(volunteer, pickup, dropoff, quantity) {
  if (!volunteer.available) {
    return { eligible: false, available: false };
  }

  const volunteerToPickupKm = distanceKm(volunteer.location, pickup);
  const volunteerToDropoffKm = distanceKm(volunteer.location, dropoff);
  if (
    volunteer.capacity < quantity ||
    volunteerToPickupKm > volunteer.radiusKm ||
    volunteerToDropoffKm > volunteer.radiusKm
  ) {
    return { eligible: false, available: true };
  }

  return {
    eligible: true,
    available: true,
    estimatedDistanceKm: volunteerToPickupKm + distanceKm(pickup, dropoff),
  };
}

function computeProtectedUsed(protectedStock, priority, quantity, availableAtSupply) {
  if (priority !== "Critical") return 0;
  const freeStock = Math.max(0, availableAtSupply - protectedStock);
  return Math.max(0, quantity - freeStock);
}

function compareOfferOptions(first, second) {
  return (
    second.volunteer.capacity - first.volunteer.capacity ||
    first.estimatedDistanceKm - second.estimatedDistanceKm ||
    (first.supply ? first.supply.id.localeCompare(second.supply.id) : 0) ||
    first.volunteer.id.localeCompare(second.volunteer.id)
  );
}

function eligibleCandidatesFor(state, proposal) {
  const candidates = [];
  for (const volunteer of state.volunteers) {
    const evaluation = evaluateVolunteerForOffer(
      volunteer,
      proposal.pickup,
      proposal.dropoff,
      proposal.quantity,
    );
    if (!evaluation.eligible) continue;
    candidates.push({
      volunteer,
      estimatedDistanceKm: evaluation.estimatedDistanceKm,
    });
  }

  return candidates
    .sort(compareOfferOptions)
    .map(({ volunteer, estimatedDistanceKm }) => ({
      volunteerId: volunteer.id,
      name: volunteer.name,
      capacity: volunteer.capacity,
      ...routeMetrics(estimatedDistanceKm),
    }));
}

/**
 * Protect surplus inventory for emergencies. Recalculate this whenever demand,
 * stock, or the selected reserve percentage changes.
 */
export function rebalanceReserve(state) {
  const availableInventory = state.supplies.reduce(
    (total, supply) => total + supply.onHand - supply.reserved,
    0,
  );

  // Critical requests can draw on the reserve itself, so they do not reduce
  // the amount protected from Normal and High requests.
  const noncriticalPendingDemand = state.requests
    .filter((request) => request.urgency !== "Critical")
    .reduce((total, request) => total + Math.max(0, pendingFor(request)), 0);

  // Keep the percentage based on stock originally registered so normal
  // deliveries do not shrink the emergency reserve.
  const reserveBasis = Number.isFinite(state.reserveBasis)
    ? state.reserveBasis
    : availableInventory;
  const reserveLimit = Math.floor((reserveBasis * state.reservePercent) / 100);
  let remainingReserve = Math.min(
    Math.max(0, availableInventory - noncriticalPendingDemand),
    reserveLimit,
  );

  for (const supply of state.supplies) {
    const unreservedStock = Math.max(0, supply.onHand - supply.reserved);
    supply.protected = Math.min(unreservedStock, remainingReserve);
    remainingReserve -= supply.protected;
  }
}

function findBestOption(
  state,
  plannedSupplyById,
  plannedBusyVolunteerIds,
  request,
  remainingDemand,
) {
  const feasibleOptions = [];
  const globalFreeStock = [...plannedSupplyById.values()].reduce(
    (total, supply) => total + Math.max(0, supply.available - supply.protected),
    0,
  );

  for (const supply of state.supplies) {
    const plannedSupply = plannedSupplyById.get(supply.id);
    const freeAtSupply = Math.max(
      0,
      plannedSupply.available - plannedSupply.protected,
    );
    const canUseReserve =
      request.urgency === "Critical" &&
      remainingDemand > globalFreeStock &&
      freeAtSupply === globalFreeStock;
    const usableStock = usableStockFor(
      plannedSupply.available,
      plannedSupply.protected,
      canUseReserve,
    );
    const proposedQuantity = Math.min(remainingDemand, usableStock);
    if (proposedQuantity <= 0) continue;

    for (const volunteer of state.volunteers) {
      if (plannedBusyVolunteerIds.has(volunteer.id)) continue;

      const evaluation = evaluateVolunteerForOffer(
        volunteer,
        supply.location,
        request.location,
        proposedQuantity,
      );
      if (!evaluation.eligible) continue;

      feasibleOptions.push({
        supply,
        volunteer,
        quantity: proposedQuantity,
        estimatedDistanceKm: evaluation.estimatedDistanceKm,
      });
    }
  }

  feasibleOptions.sort(compareOfferOptions);
  return feasibleOptions[0] || null;
}

/**
 * Create temporary offers in priority order. Offers are suggestions: this
 * function does not reserve inventory or change real volunteer availability.
 */
export function planAllocations(state, { now = new Date().toISOString() } = {}) {
  rebalanceReserve(state);

  const plannedSupplyById = new Map(
    state.supplies.map((supply) => [
      supply.id,
      {
        available: supply.onHand - supply.reserved,
        protected: supply.protected,
      },
    ]),
  );
  const plannedBusyVolunteerIds = new Set();
  const proposals = [];
  const offerKeyCounts = new Map();
  const prioritizedRequests = [...state.requests].sort(
    (firstRequest, secondRequest) =>
      PRIORITY[firstRequest.urgency] - PRIORITY[secondRequest.urgency] ||
      firstRequest.createdAt.localeCompare(secondRequest.createdAt) ||
      firstRequest.id.localeCompare(secondRequest.id),
  );

  for (const request of prioritizedRequests) {
    let remainingDemand = Math.max(0, pendingFor(request));

    while (remainingDemand > 0) {
      const selectedOption = findBestOption(
        state,
        plannedSupplyById,
        plannedBusyVolunteerIds,
        request,
        remainingDemand,
      );
      if (!selectedOption) break;

      const baseOfferKey = `${request.id}:${selectedOption.supply.id}:${selectedOption.volunteer.id}`;
      const occurrence = (offerKeyCounts.get(baseOfferKey) || 0) + 1;
      offerKeyCounts.set(baseOfferKey, occurrence);

      const selectedSupply = plannedSupplyById.get(selectedOption.supply.id);
      const protectedUsed = computeProtectedUsed(
        selectedSupply.protected,
        request.urgency,
        selectedOption.quantity,
        selectedSupply.available,
      );

      proposals.push({
        id: `offer-${request.id}-${selectedOption.supply.id}-${selectedOption.volunteer.id}-${occurrence}`,
        supplyId: selectedOption.supply.id,
        requestId: request.id,
        volunteerId: selectedOption.volunteer.id,
        quantity: selectedOption.quantity,
        protectedUsed,
        priority: request.urgency,
        pickup: { ...selectedOption.supply.location },
        dropoff: { ...request.location },
        ...routeMetrics(selectedOption.estimatedDistanceKm),
        status: "Proposed",
        createdAt: now,
      });

      selectedSupply.available -= selectedOption.quantity;
      selectedSupply.protected -= protectedUsed;
      remainingDemand -= selectedOption.quantity;
      plannedBusyVolunteerIds.add(selectedOption.volunteer.id);
    }
  }

  state.proposals = proposals;
  return proposals;
}

/** Throw when a state change breaks supply, request, volunteer, or delivery rules. */
export function assertInvariants(state) {
  const supplyIds = new Set();
  for (const supply of state.supplies) {
    supplyIds.add(supply.id);
    if (
      !Number.isInteger(supply.onHand) ||
      !Number.isInteger(supply.reserved) ||
      !Number.isInteger(supply.protected) ||
      supply.onHand < 0 ||
      supply.reserved < 0 ||
      supply.protected < 0 ||
      supply.reserved + supply.protected > supply.onHand
    ) {
      throw new Error(`Supply invariant failed: ${supply.id}`);
    }
  }

  const requestIds = new Set();
  for (const request of state.requests) {
    requestIds.add(request.id);
    const accountedFor = request.reserved + request.inTransit + request.delivered;
    if (
      !Number.isInteger(request.quantity) ||
      !Number.isInteger(request.reserved) ||
      !Number.isInteger(request.inTransit) ||
      !Number.isInteger(request.delivered) ||
      request.quantity <= 0 ||
      request.reserved < 0 ||
      request.inTransit < 0 ||
      request.delivered < 0 ||
      accountedFor > request.quantity
    ) {
      throw new Error(`Request invariant failed: ${request.id}`);
    }
  }

  const volunteerIds = new Set(state.volunteers.map((volunteer) => volunteer.id));
  const busyVolunteerIds = new Set();
  const reservedBySupplyId = new Map();
  for (const delivery of state.deliveries) {
    if (
      !supplyIds.has(delivery.supplyId) ||
      !requestIds.has(delivery.requestId) ||
      !volunteerIds.has(delivery.volunteerId)
    ) {
      throw new Error(`Delivery reference invariant failed: ${delivery.id}`);
    }
    if (!Number.isInteger(delivery.quantity) || delivery.quantity <= 0) {
      throw new Error(`Delivery quantity invariant failed: ${delivery.id}`);
    }
    if (ACTIVE_DELIVERY_STATUSES.has(delivery.status)) {
      busyVolunteerIds.add(delivery.volunteerId);
    }
    if (delivery.status === "Accepted") {
      reservedBySupplyId.set(
        delivery.supplyId,
        (reservedBySupplyId.get(delivery.supplyId) || 0) + delivery.quantity,
      );
    }
  }

  for (const supply of state.supplies) {
    if ((reservedBySupplyId.get(supply.id) || 0) !== supply.reserved) {
      throw new Error(`Supply reservation invariant failed: ${supply.id}`);
    }
  }

  for (const volunteer of state.volunteers) {
    if (volunteer.available === busyVolunteerIds.has(volunteer.id)) {
      throw new Error(`Volunteer availability invariant failed: ${volunteer.id}`);
    }
  }
}

function computePriorityVsFifo(state, { free, protectedStock, criticalPending }) {
  if (!state.requests.length || !state.supplies.length) return null;

  let fifoFree = free;
  let fifoCritical = 0;
  const arrivalOrder = [...state.requests].sort(
    (first, second) =>
      first.createdAt.localeCompare(second.createdAt) ||
      first.id.localeCompare(second.id),
  );
  for (const request of arrivalOrder) {
    const take = Math.min(Math.max(0, pendingFor(request)), fifoFree);
    fifoFree -= take;
    if (request.urgency === "Critical") fifoCritical += take;
  }

  const priorityCritical = state.proposals
    .filter((proposal) => proposal.priority === "Critical")
    .reduce((total, proposal) => total + proposal.quantity, 0);

  return {
    criticalPending,
    priorityCritical,
    fifoCritical,
    protectedStock,
  };
}

/** Build the totals displayed by the dashboard from live session records. */
export function summarize(state) {
  const sum = (records, getValue) =>
    records.reduce((total, record) => total + getValue(record), 0);

  const protectedStock = sum(state.supplies, (supply) => supply.protected);
  const free = sum(
    state.supplies,
    (supply) => supply.onHand - supply.reserved - supply.protected,
  );
  const criticalPending = sum(
    state.requests.filter((request) => request.urgency === "Critical"),
    (request) => Math.max(0, pendingFor(request)),
  );

  return {
    supply: sum(state.supplies, (supply) => supply.onHand),
    requested: sum(state.requests, (request) => request.quantity),
    reserved: sum(state.supplies, (supply) => supply.reserved),
    protected: protectedStock,
    free,
    inTransit: sum(state.requests, (request) => request.inTransit),
    delivered: sum(state.requests, (request) => request.delivered),
    criticalPending,
    activeVolunteers: state.volunteers.filter((volunteer) => volunteer.available).length,
    activeDeliveries: state.deliveries.filter((delivery) =>
      ACTIVE_DELIVERY_STATUSES.has(delivery.status),
    ).length,
    priorityVsFifo: computePriorityVsFifo(state, {
      free,
      protectedStock,
      criticalPending,
    }),
  };
}

export function toDashboardView(sessionId, state) {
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

function assertActionUnused(sessionState, body) {
  const actionId = parseActionId(body);
  if (sessionState.actions.includes(actionId)) {
    throw new DomainError("conflict", "Action already processed");
  }
  return actionId;
}

function recordAction(sessionState, actionId) {
  sessionState.actions.push(actionId);
  if (sessionState.actions.length > CONSTRAINTS.maxActionsLog) {
    sessionState.actions.splice(0, sessionState.actions.length - CONSTRAINTS.maxActionsLog);
  }
}

function assertRecordCapacity(records, recordType) {
  if (records.length >= CONSTRAINTS.maxRecordsPerType) {
    throw new DomainError("invalid_input", `Maximum ${recordType} records reached`);
  }
}

function transitionDelivery(sessionState, body, spec) {
  const delivery = sessionState.deliveries.find(
    (candidate) => candidate.id === body.deliveryId,
  );
  if (!delivery) throw new DomainError("not_found", "Delivery not found");
  if (body.volunteerId !== delivery.volunteerId) {
    throw new DomainError("forbidden", "This delivery belongs to another volunteer");
  }

  const actionId = assertActionUnused(sessionState, body);
  if (delivery.status !== spec.requiredStatus) {
    throw new DomainError("conflict", spec.invalidStatusMessage);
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

  spec.apply({ delivery, supply, request, volunteer });
  recordAction(sessionState, actionId);
  return delivery;
}

const OPERATIONS = {
  supply(sessionState, body) {
    assertRecordCapacity(sessionState.supplies, "supply");
    const onHand = parsePositiveInt(body.quantity, "Quantity");
    const supply = makeSupply({
      name: parseName(body.name, "Collection point name"),
      location: parseLocation(body),
      onHand,
      createdAt: new Date().toISOString(),
    });
    sessionState.supplies.push(supply);
    sessionState.reserveBasis += onHand;
    return supply;
  },

  request(sessionState, body) {
    assertRecordCapacity(sessionState.requests, "request");
    const request = makeRequest({
      name: parseName(body.name, "Shelter name"),
      location: parseLocation(body),
      quantity: parsePositiveInt(body.quantity, "Quantity"),
      urgency: parseUrgency(body.urgency, "Normal"),
      reason: parseReason(body.reason),
      createdAt: new Date().toISOString(),
    });
    sessionState.requests.push(request);
    return request;
  },

  increaseRequest(sessionState, body) {
    const request = sessionState.requests.find(
      (candidate) => candidate.id === body.requestId,
    );
    if (!request) {
      throw new DomainError("not_found", "Request not found");
    }
    const addedQuantity = parsePositiveInt(body.quantity, "Increase");
    if (request.quantity + addedQuantity > CONSTRAINTS.maxQuantity) {
      throw new DomainError(
        "invalid_input",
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
    const volunteer = makeVolunteer({
      name: parseName(body.name, "Volunteer name"),
      location: parseLocation(body),
      capacity: parsePositiveInt(body.capacity, "Capacity"),
      radiusKm: parsePositiveNumber(body.radiusKm, "Service radius"),
      createdAt: new Date().toISOString(),
    });
    sessionState.volunteers.push(volunteer);
    return volunteer;
  },

  reserve(sessionState, body) {
    const reservePercent = parseIntInRange(
      body.percent,
      "Reserve percentage",
      0,
      CONSTRAINTS.maxReservePercent,
    );
    sessionState.reservePercent = reservePercent;
    return { reservePercent };
  },

  plan(sessionState) {
    return planAllocations(sessionState);
  },

  accept(sessionState, body) {
    if (sessionState.deliveries.length >= CONSTRAINTS.maxDeliveries) {
      throw new DomainError("invalid_input", "Maximum delivery records reached");
    }
    const actionId = assertActionUnused(sessionState, body);

    const proposal = sessionState.proposals.find(
      (candidate) => candidate.id === body.offerId,
    );
    if (!proposal) {
      throw new DomainError("conflict", "Offer is no longer available");
    }

    const volunteer = sessionState.volunteers.find(
      (candidate) => candidate.id === body.volunteerId,
    );
    if (!volunteer) {
      throw new DomainError("forbidden", "Volunteer is not part of this session");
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
    const availableAtSupply = supply ? supply.onHand - supply.reserved : 0;
    const protectedStockUsed = supply
      ? computeProtectedUsed(
          supply.protected,
          proposal.priority,
          proposal.quantity,
          availableAtSupply,
        )
      : 0;
    const globalFreeStock = sessionState.supplies.reduce(
      (total, candidate) =>
        total +
        Math.max(
          0,
          candidate.onHand - candidate.reserved - candidate.protected,
        ),
      0,
    );
    const freeAtSupply = Math.max(
      0,
      availableAtSupply - (supply?.protected || 0),
    );
    const freeStockExistsElsewhere = globalFreeStock > freeAtSupply;
    if (
      !evaluation.available ||
      !request ||
      !supply ||
      pendingFor(request) < proposal.quantity ||
      usableStockFor(
        availableAtSupply,
        supply.protected,
        proposal.priority === "Critical" && !freeStockExistsElsewhere,
      ) < proposal.quantity ||
      (proposal.priority === "Critical" &&
        protectedStockUsed > 0 &&
        freeStockExistsElsewhere)
    ) {
      throw new DomainError("conflict", "Offer is no longer feasible");
    }
    if (!evaluation.eligible) {
      throw new DomainError(
        "forbidden",
        "Volunteer capacity or service radius does not fit this offer",
      );
    }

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

export function createSessionState(fixtureName = "empty", nowSeconds) {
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
    expiresAt: nowSeconds + SESSION_TTL_SECONDS,
  };

  seedFixture(state, fixtureName, new Date(nowSeconds * 1000).toISOString());
  planAllocations(state);
  return state;
}

export function applyOperation(state, action, body = {}) {
  const operation = OPERATIONS[action];
  if (!operation) {
    throw new DomainError("not_found", "Unknown operation");
  }
  const result = operation(state, body);
  if (action !== "plan") {
    planAllocations(state);
  }
  return result;
}
