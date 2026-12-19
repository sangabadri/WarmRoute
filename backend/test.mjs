import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { CONSTRAINTS, pendingFor } from "./core.mjs";
import { createHandler, createMemoryStore, handle } from "./index.mjs";
import { createService } from "./service.mjs";

let nowSeconds = Math.floor(Date.now() / 1000);
const testStore = createMemoryStore({ now: () => nowSeconds });
const service = createService(testStore, { now: () => nowSeconds });
const testHandler = createHandler(service);

async function createTestSession() {
  const { sessionId } = await service.createSession();

  return {
    sessionId,
    run: async (action, body = {}) => {
      if (action === "accept") {
        const dashboard = await service.dashboard(sessionId);
        const offer = dashboard.proposals.find(
          (proposal) => proposal.id === body.offerId,
        );
        body.volunteerId ??= offer?.volunteerId;
        body.actionId ??= randomUUID();
      }

      if (["pickup", "deliver", "cancel"].includes(action)) {
        const dashboard = await service.dashboard(sessionId);
        const delivery = dashboard.deliveries.find(
          (candidate) => candidate.id === body.deliveryId,
        );
        body.volunteerId ??= delivery?.volunteerId;
        body.actionId ??= randomUUID();
      }

      return service.execute(sessionId, action, body);
    },
  };
}

async function testAllocationPriorityAndCompetingClaims() {
  const { sessionId, run } = await createTestSession();

  await run("supply", {
    name: "Depot",
    quantity: 60,
    lat: 40,
    lng: -74,
  });
  await run("request", {
    name: "Critical shelter",
    quantity: 40,
    urgency: "Critical",
    lat: 40.01,
    lng: -74,
  });
  await run("request", {
    name: "High-priority shelter",
    quantity: 60,
    urgency: "High",
    lat: 40.02,
    lng: -74,
  });

  for (const volunteerName of ["Volunteer 1", "Volunteer 2"]) {
    await run("volunteer", {
      name: volunteerName,
      capacity: 60,
      radiusKm: 100,
      lat: 40,
      lng: -74,
    });
  }

  const dashboard = await service.dashboard(sessionId);
  assert.equal(dashboard.proposals[0].priority, "Critical");
  assert.equal(dashboard.proposals[0].quantity, 40);
  assert.equal(dashboard.proposals[0].etaMinutes, 3);

  const proposedHighPriorityUnits = dashboard.proposals
    .filter((proposal) => proposal.priority === "High")
    .reduce((total, proposal) => total + proposal.quantity, 0);

  // The total supply is 60, so High requests can only be offered the remainder.
  assert.equal(dashboard.proposals[0].quantity + proposedHighPriorityUnits, 60);

  // Making proposals must not reserve or remove real stock.
  assert.equal(dashboard.supplies[0].onHand, 60);
  assert.equal(dashboard.summary.free, 60);

  const firstOffer = dashboard.proposals[0];
  const competingVolunteer = dashboard.volunteers.find(
    (volunteer) =>
      volunteer.id !== firstOffer.volunteerId &&
      volunteer.capacity >= firstOffer.quantity,
  );
  assert(competingVolunteer);
  const competingClaims = await Promise.allSettled([
    run("accept", { offerId: firstOffer.id }),
    run("accept", {
      offerId: firstOffer.id,
      volunteerId: competingVolunteer.id,
    }),
  ]);

  assert.equal(
    competingClaims.filter((claim) => claim.status === "fulfilled").length,
    1,
  );
  assert.equal(
    competingClaims.filter((claim) => claim.status === "rejected").length,
    1,
  );

  const rejectedClaim = competingClaims.find(
    (claim) => claim.status === "rejected",
  );
  assert.equal(rejectedClaim.reason.status, 409);

  const stateAfterRace = await service.dashboard(sessionId);
  assert.equal(stateAfterRace.deliveries.length, 1);
  assert(stateAfterRace.supplies[0].reserved <= 60);
  assert(stateAfterRace.supplies[0].onHand >= 0);
}

async function testDeliveryLifecycle() {
  const { sessionId, run } = await createTestSession();

  await run("supply", {
    name: "Lifecycle depot",
    quantity: 50,
    lat: 40,
    lng: -74,
  });
  await run("request", {
    name: "Lifecycle shelter",
    quantity: 20,
    lat: 40.01,
    lng: -74,
  });
  await run("volunteer", {
    name: "Lifecycle volunteer",
    capacity: 30,
    radiusKm: 50,
    lat: 40,
    lng: -74,
  });

  let dashboard = await service.dashboard(sessionId);
  const offer = dashboard.proposals[0];

  await assert.rejects(
    run("accept", {
      offerId: offer.id,
      volunteerId: "not-this-session",
      actionId: randomUUID(),
    }),
    (error) => error.status === 403,
  );

  await run("accept", { offerId: offer.id });

  dashboard = await service.dashboard(sessionId);
  const delivery = dashboard.deliveries[0];
  assert.equal(dashboard.supplies[0].reserved, 20);

  await run("pickup", { deliveryId: delivery.id });
  dashboard = await service.dashboard(sessionId);
  assert.equal(dashboard.supplies[0].onHand, 30);
  assert.equal(
    dashboard.requests.find((request) => request.id === delivery.requestId)
      .inTransit,
    20,
  );
  await assert.rejects(run("cancel", { deliveryId: delivery.id }));

  await run("deliver", { deliveryId: delivery.id });
  dashboard = await service.dashboard(sessionId);
  assert.equal(dashboard.requests[0].delivered, 20);
  await assert.rejects(run("deliver", { deliveryId: delivery.id }));
}

async function testEmergencyReserve() {
  const { sessionId, run } = await createTestSession();

  await run("supply", {
    name: "Reserve depot",
    quantity: 150,
    lat: 41,
    lng: -73,
  });
  await run("request", {
    name: "Shelter",
    quantity: 100,
    lat: 41.01,
    lng: -73,
  });
  await run("volunteer", {
    name: "Reserve volunteer",
    capacity: 150,
    radiusKm: 50,
    lat: 41,
    lng: -73,
  });

  let dashboard = await service.dashboard(sessionId);
  assert.equal(dashboard.summary.protected, 30);
  assert.equal(dashboard.summary.free, 120);

  const normalOffer = dashboard.proposals[0];
  assert.equal(normalOffer.quantity, 100);
  await run("accept", { offerId: normalOffer.id });
  dashboard = await service.dashboard(sessionId);
  const normalDelivery = dashboard.deliveries[0];
  await run("pickup", { deliveryId: normalDelivery.id });
  await run("deliver", { deliveryId: normalDelivery.id });

  dashboard = await service.dashboard(sessionId);
  assert.equal(dashboard.supplies[0].onHand, 50);
  assert.equal(dashboard.summary.protected, 30);
  assert.equal(dashboard.summary.free, 20);

  await run("request", {
    name: "Emergency shelter",
    quantity: 25,
    urgency: "Critical",
    lat: 41.01,
    lng: -73,
  });

  dashboard = await service.dashboard(sessionId);
  const criticalOffer = dashboard.proposals.find(
    (proposal) => proposal.priority === "Critical",
  );
  assert.equal(criticalOffer.quantity, 25);

  await run("accept", { offerId: criticalOffer.id });
  dashboard = await service.dashboard(sessionId);
  assert.equal(dashboard.supplies[0].reserved, 25);
  assert.equal(dashboard.summary.protected, 25);
  assert.equal(dashboard.summary.free, 0);

  await run("reserve", { percent: 0 });
  dashboard = await service.dashboard(sessionId);
  assert.equal(dashboard.summary.protected, 0);
  assert.equal(dashboard.summary.free, 25);
}

async function testCancellationBeforePickup() {
  const { sessionId, run } = await createTestSession();

  await run("supply", {
    name: "Cancellation depot",
    quantity: 50,
    lat: 42,
    lng: -72,
  });
  await run("request", {
    name: "Cancellation shelter",
    quantity: 20,
    lat: 42.01,
    lng: -72,
  });
  await run("volunteer", {
    name: "Cancellation volunteer",
    capacity: 30,
    radiusKm: 50,
    lat: 42,
    lng: -72,
  });

  let dashboard = await service.dashboard(sessionId);
  await run("accept", { offerId: dashboard.proposals[0].id });
  dashboard = await service.dashboard(sessionId);
  const delivery = dashboard.deliveries[0];

  await run("cancel", { deliveryId: delivery.id });
  dashboard = await service.dashboard(sessionId);

  assert.equal(dashboard.supplies[0].reserved, 0);
  assert.equal(dashboard.requests[0].reserved, 0);
  assert.equal(dashboard.volunteers[0].available, true);
  assert(dashboard.proposals.length > 0);
}

async function testDemandIncreaseDuringTransit() {
  const { sessionId, run } = await createTestSession();

  await run("supply", {
    name: "Mid-route depot",
    quantity: 60,
    lat: 44,
    lng: -70,
  });
  await run("request", {
    name: "Mid-route shelter",
    quantity: 40,
    urgency: "Critical",
    lat: 44.01,
    lng: -70,
  });
  await run("volunteer", {
    name: "First volunteer",
    capacity: 40,
    radiusKm: 50,
    lat: 44,
    lng: -70,
  });
  await run("volunteer", {
    name: "Second volunteer",
    capacity: 20,
    radiusKm: 50,
    lat: 44,
    lng: -70,
  });

  let dashboard = await service.dashboard(sessionId);
  const offer = dashboard.proposals[0];
  await run("accept", { offerId: offer.id });
  dashboard = await service.dashboard(sessionId);
  const activeDelivery = dashboard.deliveries[0];
  await run("pickup", { deliveryId: activeDelivery.id });

  await run("increaseRequest", {
    requestId: activeDelivery.requestId,
    quantity: 10,
    urgency: "Critical",
  });

  dashboard = await service.dashboard(sessionId);
  const updatedRequest = dashboard.requests[0];
  const originalDelivery = dashboard.deliveries.find(
    (delivery) => delivery.id === activeDelivery.id,
  );

  assert.equal(updatedRequest.inTransit, 40);
  assert.equal(pendingFor(updatedRequest), 10);
  assert.equal(originalDelivery.status, "Picked Up");
  assert(
    dashboard.proposals.some(
      (proposal) =>
        proposal.requestId === updatedRequest.id && proposal.quantity === 10,
    ),
  );
}

async function testSessionIsolation() {
  const firstSession = await createTestSession();
  const secondSession = await createTestSession();

  await firstSession.run("supply", {
    name: "Private depot",
    quantity: 10,
    lat: 43,
    lng: -71,
  });

  const secondDashboard = await service.dashboard(secondSession.sessionId);
  assert.equal(secondDashboard.supplies.length, 0);
  await assert.rejects(service.dashboard("invalid"), (error) => {
    return error.status === 401;
  });
}

async function testHttpHandlerAndFixtures() {
  const health = await handle({
    rawPath: "/health",
    requestContext: { http: { method: "GET" } },
  });
  assert.equal(health.statusCode, 200);
  assert.deepEqual(JSON.parse(health.body), { ok: true });

  const preflight = await handle({
    rawPath: "/health",
    requestContext: { http: { method: "OPTIONS" } },
  });
  assert.equal(preflight.statusCode, 204);

  const createdSession = await handle({
    rawPath: "/session",
    requestContext: { http: { method: "POST" } },
    body: JSON.stringify({ fixture: "shortage" }),
  });
  assert.equal(createdSession.statusCode, 201);

  const shortage = JSON.parse(createdSession.body);
  assert(shortage.sessionId);
  assert.equal(shortage.supplies[0].onHand, 60);
  assert.equal(shortage.requests.length, 2);
  assert(shortage.proposals.length > 0);

  const dashboardResponse = await handle({
    rawPath: "/api/dashboard",
    requestContext: { http: { method: "GET" } },
    headers: { "x-session-id": shortage.sessionId },
  });
  assert.equal(dashboardResponse.statusCode, 200);

  const invalidFixture = await handle({
    rawPath: "/session",
    requestContext: { http: { method: "POST" } },
    body: JSON.stringify({ fixture: "made-up" }),
  });
  assert.equal(invalidFixture.statusCode, 400);

  const invalidJson = await handle({
    rawPath: "/session",
    requestContext: { http: { method: "POST" } },
    body: "{invalid json",
  });
  assert.equal(invalidJson.statusCode, 400);

  const unknownSession = await handle({
    rawPath: "/dashboard",
    requestContext: { http: { method: "GET" } },
    headers: { "x-session-id": "not-a-session" },
  });
  assert.equal(unknownSession.statusCode, 401);
}

async function testExpiredSession() {
  const { sessionId } = await createTestSession();
  nowSeconds += 24 * 60 * 60 + 1;

  await assert.rejects(service.dashboard(sessionId), (error) => {
    return error.status === 401 && error.message === "Session expired";
  });
}

async function testValidationContractsAndHardening() {
  const { sessionId, run } = await createTestSession();

  // Fractional, zero, negative, and oversized quantities must fail with 400.
  for (const badQty of [0, -5, 1.5, CONSTRAINTS.maxQuantity + 1]) {
    await assert.rejects(
      run("supply", { name: "Bad qty", quantity: badQty, lat: 19, lng: 72 }),
      (error) => error.status === 400,
    );
    await assert.rejects(
      run("request", { name: "Bad qty", quantity: badQty, lat: 19, lng: 72 }),
      (error) => error.status === 400,
    );
  }

  // Name & reason length caps must be enforced.
  await assert.rejects(
    run("supply", {
      name: "x".repeat(CONSTRAINTS.maxNameLength + 1),
      quantity: 10,
      lat: 19,
      lng: 72,
    }),
    (error) => error.status === 400,
  );
  await assert.rejects(
    run("request", {
      name: "Valid shelter",
      quantity: 10,
      reason: "r".repeat(CONSTRAINTS.maxReasonLength + 1),
      lat: 19,
      lng: 72,
    }),
    (error) => error.status === 400,
  );

  // Extra fields injected into body must not persist on records.
  await run("supply", {
    name: "Clean depot",
    quantity: 25,
    lat: 19.076,
    lng: 72.8777,
    reserved: 999,
    injectedProp: "evil",
  });
  await run("volunteer", {
    name: "Clean volunteer",
    capacity: 25,
    radiusKm: 50,
    lat: 19.076,
    lng: 72.8777,
    quantity: 999,
  });
  await run("request", {
    name: "Clean shelter",
    quantity: 15,
    urgency: "High",
    lat: 19.086,
    lng: 72.8877,
  });

  const dash = await service.dashboard(sessionId);
  assert.equal(dash.supplies[0].reserved, 0);
  assert.equal("injectedProp" in dash.supplies[0], false);
  assert.equal("quantity" in dash.volunteers[0], false);
  assert.equal("actions" in dash, false);
  assert.equal("reserveBasis" in dash, false);
  assert.equal("expiresAt" in dash, false);
  assert.equal(dash.summary.priorityVsFifo.criticalPending, 0);
  assert.equal(dash.proposals[0].candidates.length, 1);

  // Route endpoint returns schematic 3-point route for an offer or delivery.
  const route = await service.route(sessionId, { id: dash.proposals[0].id });
  assert.equal(route.mode, "schematic");
  assert.equal(route.points.length, 3);

  // Lifecycle actions require actionId and reject replays.
  const acceptRes = await run("accept", { offerId: dash.proposals[0].id });
  const deliveryId = acceptRes.result.id;
  await assert.rejects(
    service.execute(sessionId, "pickup", {
      deliveryId,
      volunteerId: acceptRes.result.volunteerId,
    }),
    (error) => error.status === 400,
  );

  const pickupActionId = randomUUID();
  await run("pickup", { deliveryId, actionId: pickupActionId });
  await assert.rejects(
    run("pickup", { deliveryId, actionId: pickupActionId }),
    (error) => error.status === 409,
  );

  // Non-object JSON payloads & oversized bodies must fail with 400 / 413.
  for (const rawBody of ["null", "[]", '"hello"', "123"]) {
    const res = await testHandler({
      rawPath: "/session",
      requestContext: { http: { method: "POST" } },
      body: rawBody,
    });
    assert.equal(res.statusCode, 400);
  }
  const bigRes = await testHandler({
    rawPath: "/session",
    requestContext: { http: { method: "POST" } },
    body: JSON.stringify({ pad: "a".repeat(CONSTRAINTS.maxBodyBytes + 100) }),
  });
  assert.equal(bigRes.statusCode, 413);

  // Restricted ALLOWED_ORIGIN omits access-control-allow-origin for untrusted origins.
  const prevAllowed = process.env.ALLOWED_ORIGIN;
  process.env.ALLOWED_ORIGIN = "https://warmroute.example.com";
  try {
    const denied = await testHandler({
      rawPath: "/health",
      requestContext: { http: { method: "GET" } },
      headers: { origin: "https://evil.example.com" },
    });
    assert.equal("access-control-allow-origin" in denied.headers, false);
    const allowed = await testHandler({
      rawPath: "/health",
      requestContext: { http: { method: "GET" } },
      headers: { origin: "https://warmroute.example.com" },
    });
    assert.equal(
      allowed.headers["access-control-allow-origin"],
      "https://warmroute.example.com",
    );
  } finally {
    if (prevAllowed === undefined) delete process.env.ALLOWED_ORIGIN;
    else process.env.ALLOWED_ORIGIN = prevAllowed;
  }
}

await testAllocationPriorityAndCompetingClaims();
await testDeliveryLifecycle();
await testEmergencyReserve();
await testCancellationBeforePickup();
await testDemandIncreaseDuringTransit();
await testSessionIsolation();
await testHttpHandlerAndFixtures();
await testExpiredSession();
await testValidationContractsAndHardening();

console.log("All backend allocation and lifecycle tests passed.");
