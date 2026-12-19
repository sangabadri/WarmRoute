import assert from "node:assert/strict";
import { assertInvariants, planAllocations } from "./domain.mjs";

const CENTER_COUNT = 100;
const STOCK_PER_SUPPLY = 10;
const REQUEST_PER_SHELTER = 5;
const FIXED_CREATED_AT = "2026-12-18T00:00:00.000Z";

function makeLocation(index) {
  const row = Math.floor(index / 10);
  const column = index % 10;

  return {
    lat: 19 + row * 0.002,
    lng: 72.8 + column * 0.002,
  };
}

function makeStressState() {
  const supplies = Array.from({ length: CENTER_COUNT }, (_, index) => ({
    id: `supply-${String(index + 1).padStart(3, "0")}`,
    name: `Supply center ${index + 1}`,
    location: makeLocation(index),
    createdAt: FIXED_CREATED_AT,
    onHand: STOCK_PER_SUPPLY,
    reserved: 0,
    protected: 0,
  }));

  const requests = Array.from({ length: CENTER_COUNT }, (_, index) => {
    let urgency = "Normal";
    if (index < 10) urgency = "Critical";
    else if (index < 40) urgency = "High";

    return {
      id: `request-${String(index + 1).padStart(3, "0")}`,
      name: `Shelter ${index + 1}`,
      location: makeLocation(index),
      createdAt: new Date(
        Date.parse(FIXED_CREATED_AT) + index * 1000,
      ).toISOString(),
      quantity: REQUEST_PER_SHELTER,
      urgency,
      reserved: 0,
      inTransit: 0,
      delivered: 0,
    };
  });

  const volunteers = Array.from({ length: CENTER_COUNT }, (_, index) => ({
    id: `volunteer-${String(index + 1).padStart(3, "0")}`,
    name: `Volunteer ${index + 1}`,
    location: makeLocation(index),
    createdAt: FIXED_CREATED_AT,
    capacity: REQUEST_PER_SHELTER,
    radiusKm: 50,
    available: true,
  }));

  return {
    supplies,
    requests,
    volunteers,
    deliveries: [],
    proposals: [],
    reservePercent: 20,
    reserveBasis: CENTER_COUNT * STOCK_PER_SUPPLY,
    actions: [],
  };
}

const state = makeStressState();
const originalStock = state.supplies.map((supply) => supply.onHand);
const originalDemand = state.requests.map((request) => request.quantity);
const startedAt = performance.now();
const proposals = planAllocations(state);
const elapsedMs = performance.now() - startedAt;

assert.equal(state.supplies.length, CENTER_COUNT);
assert.equal(state.requests.length, CENTER_COUNT);
assert.equal(state.volunteers.length, CENTER_COUNT);
assert.equal(proposals.length, CENTER_COUNT);
assert.equal(
  proposals.reduce((total, proposal) => total + proposal.quantity, 0),
  CENTER_COUNT * REQUEST_PER_SHELTER,
);

const assignedVolunteerIds = proposals.map((proposal) => proposal.volunteerId);
assert.equal(new Set(assignedVolunteerIds).size, CENTER_COUNT);

for (const request of state.requests) {
  const requestProposals = proposals.filter(
    (proposal) => proposal.requestId === request.id,
  );

  assert.equal(
    requestProposals.reduce((total, proposal) => total + proposal.quantity, 0),
    request.quantity,
    `${request.name} should receive a complete proposal`,
  );
}

for (const supply of state.supplies) {
  const proposedUnits = proposals
    .filter((proposal) => proposal.supplyId === supply.id)
    .reduce((total, proposal) => total + proposal.quantity, 0);

  assert(proposedUnits <= supply.onHand);
}

// Planning creates offers only; it must not reserve stock, fulfill demand,
// or mark any registered volunteer unavailable.
assert.deepEqual(
  state.supplies.map((supply) => supply.onHand),
  originalStock,
);
assert(state.supplies.every((supply) => supply.reserved === 0));
assert.deepEqual(
  state.requests.map((request) => request.quantity),
  originalDemand,
);
assert(
  state.requests.every(
    (request) =>
      request.reserved === 0 &&
      request.inTransit === 0 &&
      request.delivered === 0,
  ),
);
assert(state.volunteers.every((volunteer) => volunteer.available));
assertInvariants(state);

// Requests should be ordered Critical first, then High, then Normal.
const urgencyOrder = proposals.map((proposal) => proposal.priority);
assert.deepEqual(urgencyOrder.slice(0, 10), Array(10).fill("Critical"));
assert.deepEqual(urgencyOrder.slice(10, 40), Array(30).fill("High"));
assert.deepEqual(urgencyOrder.slice(40), Array(60).fill("Normal"));

// Replanning the same unchanged state should produce the same assignments.
const firstAssignmentList = proposals.map(
  ({ requestId, supplyId, volunteerId, quantity }) => ({
    requestId,
    supplyId,
    volunteerId,
    quantity,
  }),
);
const secondAssignmentList = planAllocations(state).map(
  ({ requestId, supplyId, volunteerId, quantity }) => ({
    requestId,
    supplyId,
    volunteerId,
    quantity,
  }),
);
assert.deepEqual(secondAssignmentList, firstAssignmentList);

console.log(
  `PASS 100 supplies, 100 shelters, 100 volunteers, ${proposals.length} offers in ${elapsedMs.toFixed(1)} ms`,
);
