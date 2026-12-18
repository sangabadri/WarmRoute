export const PRIORITY = {
  Critical: 0,
  High: 1,
  Normal: 2,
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

/** Return request quantity that is not reserved, in transit, or delivered. */
export function pendingFor(request) {
  return (
    request.quantity - request.reserved - request.inTransit - request.delivered
  );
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
  const reserveBasis = state.reserveBasis ?? availableInventory;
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
export function planAllocations(state) {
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
  const prioritizedRequests = [...state.requests].sort(
    (firstRequest, secondRequest) =>
      PRIORITY[firstRequest.urgency] - PRIORITY[secondRequest.urgency] ||
      firstRequest.createdAt.localeCompare(secondRequest.createdAt),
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
          if (
            !volunteer.available ||
            busyVolunteerIds.has(volunteer.id) ||
            volunteer.capacity < proposedQuantity
          ) {
            continue;
          }

          const volunteerToPickupKm = distanceKm(
            volunteer.location,
            supply.location,
          );
          const volunteerToShelterKm = distanceKm(
            volunteer.location,
            request.location,
          );

          // Both the depot and shelter must be within the volunteer's radius.
          if (
            volunteerToPickupKm > volunteer.radiusKm ||
            volunteerToShelterKm > volunteer.radiusKm
          ) {
            continue;
          }

          const pickupToShelterKm = distanceKm(
            supply.location,
            request.location,
          );

          feasibleOptions.push({
            supply,
            volunteer,
            quantity: proposedQuantity,
            estimatedDistanceKm: volunteerToPickupKm + pickupToShelterKm,
          });
        }
      }

      // Prefer larger-capacity volunteers. For equal capacity, prefer the
      // shortest volunteer-to-pickup-to-shelter straight-line estimate.
      feasibleOptions.sort(
        (firstOption, secondOption) =>
          secondOption.volunteer.capacity - firstOption.volunteer.capacity ||
          firstOption.estimatedDistanceKm - secondOption.estimatedDistanceKm ||
          firstOption.supply.id.localeCompare(secondOption.supply.id),
      );

      const selectedOption = feasibleOptions[0];
      if (!selectedOption) break;

      proposals.push({
        id: `offer-${request.id}-${selectedOption.supply.id}-${proposals.length + 1}`,
        supplyId: selectedOption.supply.id,
        requestId: request.id,
        volunteerId: selectedOption.volunteer.id,
        quantity: selectedOption.quantity,
        priority: request.urgency,
        pickup: { ...selectedOption.supply.location },
        dropoff: { ...request.location },
        distanceKm: Number(selectedOption.estimatedDistanceKm.toFixed(1)),
        etaMinutes: Math.ceil((selectedOption.estimatedDistanceKm / 25) * 60),
        status: "Proposed",
        createdAt: new Date().toISOString(),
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
      request.reserved < 0 ||
      request.inTransit < 0 ||
      request.delivered < 0 ||
      accountedFor > request.quantity
    ) {
      throw new Error(`Request invariant failed: ${request.id}`);
    }
  }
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
  };
}
