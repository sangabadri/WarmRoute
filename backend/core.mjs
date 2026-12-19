export const PRIORITY = {
  Critical: 0,
  High: 1,
  Normal: 2,
};

export const CONSTRAINTS = {
  maxRecordsPerType: 30,
  maxDeliveries: 60,
  maxReservePercent: 30,
  maxActionsLog: 200,
  maxNameLength: 120,
  maxReasonLength: 280,
  maxQuantity: 100000,
  maxRadiusKm: 1000,
  maxBodyBytes: 12000,
  maxSessionBytes: 200000,
  assumedSpeedKmh: 25,
  urgencies: ["Critical", "High", "Normal"],
};

const EARTH_RADIUS_KM = 6371;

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
    etaMinutes: Math.max(
      1,
      Math.ceil((km / CONSTRAINTS.assumedSpeedKmh) * 60),
    ),
  };
}

/** Return request quantity that is not reserved, in transit, or delivered. */
export function pendingFor(request) {
  return (
    request.quantity - request.reserved - request.inTransit - request.delivered
  );
}

/**
 * Evaluate whether a volunteer can fulfill a pickup -> dropoff leg of `quantity`.
 * Returns `{ eligible, available, estimatedDistanceKm? }`.
 */
export function evaluateVolunteerForOffer(
  volunteer,
  pickup,
  dropoff,
  quantity,
) {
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

/**
 * Compute how many protected units an allocation of `quantity` consumes.
 * Only Critical requests may draw from protected reserve.
 */
export function computeProtectedUsed(
  supply,
  priority,
  quantity,
  availableAtSupply = supply.onHand - supply.reserved,
) {
  if (priority !== "Critical") return 0;
  const freeStock = Math.max(0, availableAtSupply - supply.protected);
  return Math.max(0, quantity - freeStock);
}

/** Compute eligible volunteer candidates for a proposal on read without persisting them. */
export function eligibleCandidatesFor(state, proposal) {
  return state.volunteers
    .map((volunteer) => {
      const evaluation = evaluateVolunteerForOffer(
        volunteer,
        proposal.pickup,
        proposal.dropoff,
        proposal.quantity,
      );
      if (!evaluation.eligible) return null;
      return {
        volunteer,
        estimatedDistanceKm: evaluation.estimatedDistanceKm,
      };
    })
    .filter(Boolean)
    .sort(
      (first, second) =>
        second.volunteer.capacity - first.volunteer.capacity ||
        first.estimatedDistanceKm - second.estimatedDistanceKm ||
        first.volunteer.id.localeCompare(second.volunteer.id),
    )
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

  // Keep the percentage based on stock originally registered. This preserves
  // the reserve after normal deliveries reduce the physical stock on hand.
  const reserveBasis = Number.isFinite(state.reserveBasis)
    ? state.reserveBasis
    : availableInventory;
  const reserveLimit = Math.floor((reserveBasis * state.reservePercent) / 100);
  let remainingReserve = Math.min(
    Math.max(0, availableInventory - noncriticalPendingDemand),
    reserveLimit,
  );

  // Assign the reserve in supply-list order without touching committed stock.
  for (const supply of state.supplies) {
    const unreservedStock = Math.max(0, supply.onHand - supply.reserved);
    supply.protected = Math.min(unreservedStock, remainingReserve);
    remainingReserve -= supply.protected;
  }
}

/**
 * Create temporary offers in priority order. Offers are suggestions: this
 * function does not reserve inventory or change real volunteer availability.
 */
export function planAllocations(state, { now = new Date().toISOString() } = {}) {
  rebalanceReserve(state);

  // These maps are the planner's temporary view of stock and volunteers.
  const plannedStockBySupplyId = new Map(
    state.supplies.map((supply) => [
      supply.id,
      supply.onHand - supply.reserved,
    ]),
  );

  const busyVolunteerIds = new Set(
    state.deliveries
      .filter((delivery) => ["Accepted", "Picked Up"].includes(delivery.status))
      .map((delivery) => delivery.volunteerId),
  );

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
      const feasibleOptions = [];

      for (const supply of state.supplies) {
        let usableStock = plannedStockBySupplyId.get(supply.id);

        // Only Critical requests may use the protected part of inventory.
        if (request.urgency !== "Critical") {
          usableStock -= supply.protected;
        }

        const proposedQuantity = Math.min(remainingDemand, usableStock);
        if (proposedQuantity <= 0) continue;

        for (const volunteer of state.volunteers) {
          if (busyVolunteerIds.has(volunteer.id)) continue;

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

      // Prefer larger-capacity volunteers. For equal capacity, prefer the
      // shortest volunteer-to-pickup-to-shelter straight-line estimate.
      feasibleOptions.sort(
        (firstOption, secondOption) =>
          secondOption.volunteer.capacity - firstOption.volunteer.capacity ||
          firstOption.estimatedDistanceKm - secondOption.estimatedDistanceKm ||
          firstOption.supply.id.localeCompare(secondOption.supply.id) ||
          firstOption.volunteer.id.localeCompare(secondOption.volunteer.id),
      );

      const selectedOption = feasibleOptions[0];
      if (!selectedOption) break;

      const baseOfferKey = `${request.id}:${selectedOption.supply.id}:${selectedOption.volunteer.id}`;
      const occurrence = (offerKeyCounts.get(baseOfferKey) || 0) + 1;
      offerKeyCounts.set(baseOfferKey, occurrence);

      const protectedUsed = computeProtectedUsed(
        selectedOption.supply,
        request.urgency,
        selectedOption.quantity,
        plannedStockBySupplyId.get(selectedOption.supply.id),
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

      // Reduce only the planner's temporary numbers. Actual stock changes when
      // a volunteer accepts an offer in the service layer.
      const remainingSupply =
        plannedStockBySupplyId.get(selectedOption.supply.id) -
        selectedOption.quantity;
      plannedStockBySupplyId.set(selectedOption.supply.id, remainingSupply);
      remainingDemand -= selectedOption.quantity;
      busyVolunteerIds.add(selectedOption.volunteer.id);
    }
  }

  state.proposals = proposals;
  return proposals;
}

/** Throw when a state change breaks supply or request quantity rules. */
export function assertInvariants(state) {
  for (const supply of state.supplies) {
    const committedAndProtected = supply.reserved + supply.protected;
    if (
      !Number.isInteger(supply.onHand) ||
      !Number.isInteger(supply.reserved) ||
      !Number.isInteger(supply.protected) ||
      supply.onHand < 0 ||
      supply.reserved < 0 ||
      supply.protected < 0 ||
      committedAndProtected > supply.onHand
    ) {
      throw new Error(`Supply invariant failed: ${supply.id}`);
    }
  }

  for (const request of state.requests) {
    const accountedFor =
      request.reserved + request.inTransit + request.delivered;
    if (
      !Number.isInteger(request.quantity) ||
      !Number.isInteger(request.reserved) ||
      !Number.isInteger(request.inTransit) ||
      !Number.isInteger(request.delivered) ||
      request.reserved < 0 ||
      request.inTransit < 0 ||
      request.delivered < 0 ||
      accountedFor > request.quantity
    ) {
      throw new Error(`Request invariant failed: ${request.id}`);
    }
  }
}

function computePriorityVsFifo(state) {
  if (!state.requests.length || !state.supplies.length) return null;

  let fifoFree = state.supplies.reduce(
    (total, supply) =>
      total + Math.max(0, supply.onHand - supply.reserved - supply.protected),
    0,
  );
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
  const criticalPending = state.requests
    .filter((request) => request.urgency === "Critical")
    .reduce((total, request) => total + Math.max(0, pendingFor(request)), 0);

  return {
    criticalPending,
    priorityCritical,
    fifoCritical,
    protectedStock: state.supplies.reduce(
      (total, supply) => total + supply.protected,
      0,
    ),
  };
}

/** Build the totals displayed by the dashboard from live session records. */
export function summarize(state) {
  const sum = (records, getValue) =>
    records.reduce((total, record) => total + getValue(record), 0);

  return {
    supply: sum(state.supplies, (supply) => supply.onHand),
    requested: sum(state.requests, (request) => request.quantity),
    reserved: sum(state.supplies, (supply) => supply.reserved),
    protected: sum(state.supplies, (supply) => supply.protected),
    free: sum(
      state.supplies,
      (supply) => supply.onHand - supply.reserved - supply.protected,
    ),
    inTransit: sum(state.requests, (request) => request.inTransit),
    delivered: sum(state.requests, (request) => request.delivered),
    criticalPending: sum(
      state.requests.filter((request) => request.urgency === "Critical"),
      (request) => Math.max(0, pendingFor(request)),
    ),
    activeVolunteers: state.volunteers.filter(
      (volunteer) => volunteer.available,
    ).length,
    activeDeliveries: state.deliveries.filter((delivery) =>
      ["Accepted", "Picked Up"].includes(delivery.status),
    ).length,
    priorityVsFifo: computePriorityVsFifo(state),
  };
}
