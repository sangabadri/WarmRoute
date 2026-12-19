import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  CONSTRAINTS,
  applyOperation,
  assertInvariants,
  createSessionState,
  pendingFor,
} from "./domain.mjs";
import { createHandler } from "./http.mjs";
import { handle } from "./index.mjs";
import { createService } from "./service.mjs";
import { createDynamoStore, createMemoryStore } from "./stores.mjs";
import { createSessionClient } from "../frontend/src/session.js";
import { parseIncreasePayload, parseRegisterPayload } from "../frontend/src/formSpecs.js";
import { spreadMarkers } from "../frontend/src/mapGeometry.js";
import { projectDashboard } from "../frontend/src/viewModel.js";

function createHarness(options = {}) {
  let nowSeconds = options.initialNow ?? Math.floor(Date.now() / 1000);
  const clock = () => nowSeconds;
  const store = createMemoryStore({ now: clock, maxSessions: options.maxSessions });
  const service = createService(store, {
    now: clock,
    roadRoute: options.roadRoute ?? null,
  });
  const http = createHandler(service, { allowedOrigin: options.allowedOrigin });

  async function newSession(fixture = "empty") {
    const initial = await service.createSession(fixture);
    const { sessionId } = initial;

    return {
      sessionId,
      initial,
      dashboard: () => service.dashboard(sessionId),
      run: (action, body = {}) => service.execute(sessionId, action, { ...body }),
      accept: (offer, extra = {}) =>
        service.execute(sessionId, "accept", {
          offerId: offer.id,
          volunteerId: offer.volunteerId,
          actionId: randomUUID(),
          ...extra,
        }),
      transition: (action, delivery, extra = {}) =>
        service.execute(sessionId, action, {
          deliveryId: delivery.id,
          volunteerId: delivery.volunteerId,
          actionId: randomUUID(),
          ...extra,
        }),
    };
  }

  return {
    store,
    service,
    http,
    newSession,
    advanceSeconds: (seconds) => {
      nowSeconds += seconds;
    },
  };
}

test("priority allocation and competing claims", async () => {
  const { newSession } = createHarness();
  const s = await newSession();

  await s.run("supply", { name: "Depot", quantity: 60, lat: 40, lng: -74 });
  await s.run("request", {
    name: "Critical shelter",
    quantity: 40,
    urgency: "Critical",
    lat: 40.01,
    lng: -74,
  });
  await s.run("request", {
    name: "High-priority shelter",
    quantity: 60,
    urgency: "High",
    lat: 40.02,
    lng: -74,
  });
  for (const name of ["Volunteer 1", "Volunteer 2"]) {
    await s.run("volunteer", {
      name,
      capacity: 60,
      radiusKm: 100,
      lat: 40,
      lng: -74,
    });
  }

  const dash = await s.dashboard();
  assert.equal(dash.proposals[0].priority, "Critical");
  assert.equal(dash.proposals[0].quantity, 40);
  assert.equal(dash.proposals[0].etaMinutes, 3);
  assert.equal(dash.supplies[0].onHand, 60);
  assert.equal(dash.summary.free, 60);

  const highUnits = dash.proposals
    .filter((proposal) => proposal.priority === "High")
    .reduce((total, proposal) => total + proposal.quantity, 0);
  assert.equal(dash.proposals[0].quantity + highUnits, 60);

  // Critical pending comparison should reflect priority outperforming FIFO on free stock.
  assert.equal(dash.summary.priorityVsFifo.criticalPending, 40);
  assert.equal(dash.summary.priorityVsFifo.priorityCritical, 40);

  const firstOffer = dash.proposals[0];
  const alternate = dash.volunteers.find(
    (volunteer) =>
      volunteer.id !== firstOffer.volunteerId &&
      volunteer.capacity >= firstOffer.quantity,
  );
  assert(alternate);

  const claims = await Promise.allSettled([
    s.accept(firstOffer),
    s.accept(firstOffer, { volunteerId: alternate.id }),
  ]);
  assert.equal(claims.filter((c) => c.status === "fulfilled").length, 1);
  const rejected = claims.find((c) => c.status === "rejected");
  assert.equal(rejected.reason.code, "conflict");

  const after = await s.dashboard();
  assert.equal(after.deliveries.length, 1);
  assert(after.supplies[0].reserved <= 60);
  assert(after.supplies[0].onHand >= 0);
});

test("delivery lifecycle and volunteer ownership", async () => {
  const { newSession } = createHarness();
  const s = await newSession();

  await s.run("supply", { name: "Depot", quantity: 50, lat: 40, lng: -74 });
  await s.run("request", { name: "Shelter", quantity: 20, lat: 40.01, lng: -74 });
  await s.run("volunteer", {
    name: "Driver",
    capacity: 30,
    radiusKm: 50,
    lat: 40,
    lng: -74,
  });

  const offer = (await s.dashboard()).proposals[0];
  await assert.rejects(
    s.accept(offer, { volunteerId: "not-this-session" }),
    (error) => error.code === "forbidden",
  );

  const delivery = (await s.accept(offer)).result;
  assert.equal((await s.dashboard()).supplies[0].reserved, 20);

  await s.transition("pickup", delivery);
  let dash = await s.dashboard();
  assert.equal(dash.supplies[0].onHand, 30);
  assert.equal(dash.requests[0].inTransit, 20);
  await assert.rejects(s.transition("cancel", delivery));

  await s.transition("deliver", delivery);
  dash = await s.dashboard();
  assert.equal(dash.requests[0].delivered, 20);
  await assert.rejects(s.transition("deliver", delivery));
});

test("emergency reserve protects stock for Critical requests", async () => {
  const { newSession } = createHarness();
  const s = await newSession("surplus");

  assert.equal(s.initial.summary.protected, 30);
  assert.equal(s.initial.summary.free, 120);

  const normalOffer = s.initial.proposals[0];
  assert.equal(normalOffer.quantity, 100);
  const normalDelivery = (await s.accept(normalOffer)).result;
  await s.transition("pickup", normalDelivery);
  await s.transition("deliver", normalDelivery);

  let dash = await s.dashboard();
  assert.equal(dash.supplies[0].onHand, 50);
  assert.equal(dash.summary.protected, 30);
  assert.equal(dash.summary.free, 20);

  await s.run("request", {
    name: "Emergency shelter",
    quantity: 25,
    urgency: "Critical",
    lat: 17.395,
    lng: 78.4967,
  });
  dash = await s.dashboard();
  const criticalOffer = dash.proposals.find((p) => p.priority === "Critical");
  assert.equal(criticalOffer.quantity, 25);

  await s.accept(criticalOffer);
  dash = await s.dashboard();
  assert.equal(dash.supplies[0].reserved, 25);
  assert.equal(dash.summary.protected, 25);
  assert.equal(dash.summary.free, 0);

  await s.run("reserve", { percent: 0 });
  dash = await s.dashboard();
  assert.equal(dash.summary.protected, 0);
  assert.equal(dash.summary.free, 25);
});

test("cancellation before pickup releases stock and volunteer", async () => {
  const { newSession } = createHarness();
  const s = await newSession("surplus");

  const delivery = (await s.accept(s.initial.proposals[0])).result;
  await s.transition("cancel", delivery);

  const dash = await s.dashboard();
  assert.equal(dash.supplies[0].reserved, 0);
  assert.equal(dash.requests[0].reserved, 0);
  assert.equal(dash.volunteers[0].available, true);
  assert(dash.proposals.length > 0);
});

test("demand increase while delivery is in transit", async () => {
  const { newSession } = createHarness();
  const s = await newSession();

  await s.run("supply", { name: "Depot", quantity: 60, lat: 44, lng: -70 });
  await s.run("request", {
    name: "Shelter",
    quantity: 40,
    urgency: "Critical",
    lat: 44.01,
    lng: -70,
  });
  await s.run("volunteer", {
    name: "First",
    capacity: 40,
    radiusKm: 50,
    lat: 44,
    lng: -70,
  });
  await s.run("volunteer", {
    name: "Second",
    capacity: 20,
    radiusKm: 50,
    lat: 44,
    lng: -70,
  });

  const offer = (await s.dashboard()).proposals[0];
  const delivery = (await s.accept(offer)).result;
  await s.transition("pickup", delivery);
  await s.run("increaseRequest", {
    requestId: delivery.requestId,
    quantity: 10,
    urgency: "Critical",
  });

  const dash = await s.dashboard();
  const updated = dash.requests[0];
  assert.equal(updated.inTransit, 40);
  assert.equal(pendingFor(updated), 10);
  assert.equal(dash.deliveries[0].status, "Picked Up");
  assert(
    dash.proposals.some(
      (p) => p.requestId === updated.id && p.quantity === 10,
    ),
  );
});

test("session isolation and expiration", async () => {
  const harness = createHarness();
  const first = await harness.newSession();
  const second = await harness.newSession();

  await first.run("supply", { name: "Private", quantity: 10, lat: 43, lng: -71 });
  assert.equal((await second.dashboard()).supplies.length, 0);
  await assert.rejects(
    harness.service.dashboard("invalid"),
    (error) => error.code === "unauthorized",
  );

  harness.advanceSeconds(24 * 60 * 60 + 1);
  await assert.rejects(
    first.dashboard(),
    (error) => error.code === "unauthorized" && error.message === "Session expired",
  );
});

test("HTTP handler, fixtures, CORS, and error boundaries", async () => {
  const adminEmail = process.env.ADMIN_EMAIL || "admin@test.local";
  const adminPassword = process.env.ADMIN_PASSWORD || "test-admin-password-123";
  process.env.ADMIN_EMAIL = adminEmail;
  process.env.ADMIN_PASSWORD = adminPassword;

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

  const unauthSession = await handle({
    rawPath: "/session",
    requestContext: { http: { method: "POST" } },
    body: JSON.stringify({ fixture: "shortage" }),
  });
  assert.equal(unauthSession.statusCode, 401);

  const signInRes = await handle({
    rawPath: "/auth/signin",
    requestContext: { http: { method: "POST" } },
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  assert.equal(signInRes.statusCode, 200);
  const { token } = JSON.parse(signInRes.body);
  const authHeader = { authorization: `Bearer ${token}` };

  const created = await handle({
    rawPath: "/session",
    requestContext: { http: { method: "POST" } },
    headers: authHeader,
    body: JSON.stringify({ fixture: "shortage" }),
  });
  assert.equal(created.statusCode, 201);
  const shortage = JSON.parse(created.body);

  // Case-insensitive session header lookup works across API Gateway variants.
  const dashboardRes = await handle({
    rawPath: "/api/dashboard",
    requestContext: { http: { method: "GET" } },
    headers: { ...authHeader, "X-SESSION-ID": shortage.sessionId },
  });
  assert.equal(dashboardRes.statusCode, 200);

  // HTTP /api/requests/increase path maps cleanly through ACTION_BY_PATH.
  assert.equal(shortage.summary.priorityVsFifo.fifoCritical, 0);
  const highReq = shortage.requests.find((r) => r.urgency === "High");
  const incRes = await handle({
    rawPath: "/api/requests/increase",
    requestContext: { http: { method: "POST" } },
    headers: { ...authHeader, "x-session-id": shortage.sessionId },
    body: JSON.stringify({
      requestId: highReq.id,
      quantity: 5,
      urgency: "Critical",
    }),
  });
  assert.equal(incRes.statusCode, 200);
  assert.equal(
    JSON.parse(incRes.body).dashboard.requests.find((r) => r.id === highReq.id).urgency,
    "Critical",
  );

  for (const rawBody of ["{invalid", "null", "[]", '"hello"', "123"]) {
    const res = await handle({
      rawPath: "/session",
      requestContext: { http: { method: "POST" } },
      headers: authHeader,
      body: rawBody,
    });
    assert.equal(res.statusCode, 400);
  }

  const badFixture = await handle({
    rawPath: "/session",
    requestContext: { http: { method: "POST" } },
    headers: authHeader,
    body: JSON.stringify({ fixture: "made-up" }),
  });
  assert.equal(badFixture.statusCode, 400);

  const bigRes = await handle({
    rawPath: "/session",
    requestContext: { http: { method: "POST" } },
    headers: authHeader,
    body: JSON.stringify({ pad: "a".repeat(CONSTRAINTS.maxBodyBytes + 100) }),
  });
  assert.equal(bigRes.statusCode, 413);

  // Restricted allowedOrigin denies unknown origins with mixed header casing.
  const restricted = createHarness({
    allowedOrigin: "https://warmroute.example.com",
  });
  const denied = await restricted.http({
    rawPath: "/health",
    requestContext: { http: { method: "GET" } },
    headers: { ORIGIN: "https://evil.example.com" },
  });
  assert.equal("access-control-allow-origin" in denied.headers, false);
  const allowed = await restricted.http({
    rawPath: "/health",
    requestContext: { http: { method: "GET" } },
    headers: { ORIGIN: "https://warmroute.example.com" },
  });
  assert.equal(
    allowed.headers["access-control-allow-origin"],
    "https://warmroute.example.com",
  );

  // Non-HttpError errors carrying a .status property must not leak their message.
  const leakyService = {
    async dashboard() {
      const err = new Error("secret internal detail");
      err.status = 403;
      throw err;
    },
  };
  const leakyRes = await createHandler(leakyService)({
    rawPath: "/dashboard",
    requestContext: { http: { method: "GET" } },
  });
  assert.equal(leakyRes.statusCode, 500);
  assert.equal(JSON.parse(leakyRes.body).error, "Internal server error");
});

test("validation contracts, field allow-lists, replay protection, and limits", async () => {
  const { newSession, service } = createHarness();
  const s = await newSession();

  for (const badQty of [0, -5, 1.5, CONSTRAINTS.maxQuantity + 1]) {
    await assert.rejects(
      s.run("supply", { name: "Bad", quantity: badQty, lat: 19, lng: 72 }),
      (error) => error.code === "invalid_input",
    );
    await assert.rejects(
      s.run("request", { name: "Bad", quantity: badQty, lat: 19, lng: 72 }),
      (error) => error.code === "invalid_input",
    );
  }

  await assert.rejects(
    s.run("supply", {
      name: "x".repeat(CONSTRAINTS.maxNameLength + 1),
      quantity: 10,
      lat: 19,
      lng: 72,
    }),
    (error) => error.code === "invalid_input",
  );
  await assert.rejects(
    s.run("request", {
      name: "Valid",
      quantity: 10,
      reason: "r".repeat(CONSTRAINTS.maxReasonLength + 1),
      lat: 19,
      lng: 72,
    }),
    (error) => error.code === "invalid_input",
  );

  await s.run("supply", {
    name: "Clean depot",
    quantity: 25,
    lat: 19.076,
    lng: 72.8777,
    reserved: 999,
    injectedProp: "evil",
  });
  await s.run("volunteer", {
    name: "Clean volunteer",
    capacity: 25,
    radiusKm: 50,
    lat: 19.076,
    lng: 72.8777,
    quantity: 999,
  });
  await s.run("request", {
    name: "Clean shelter",
    quantity: 15,
    urgency: "High",
    lat: 19.086,
    lng: 72.8877,
  });

  const dash = await s.dashboard();
  assert.equal(dash.supplies[0].reserved, 0);
  assert.equal("injectedProp" in dash.supplies[0], false);
  assert.equal("quantity" in dash.volunteers[0], false);
  assert.equal("actions" in dash, false);
  assert.equal("reserveBasis" in dash, false);
  assert.equal("expiresAt" in dash, false);
  assert.equal(dash.proposals[0].candidates.length, 1);

  const acceptRes = await s.accept(dash.proposals[0]);
  assert.equal("summary" in acceptRes, false);
  const delivery = acceptRes.result;

  await assert.rejects(
    s.run("pickup", {
      deliveryId: delivery.id,
      volunteerId: delivery.volunteerId,
    }),
    (error) => error.code === "invalid_input",
  );
  const actionId = randomUUID();
  await s.transition("pickup", delivery, { actionId });
  await assert.rejects(
    s.transition("pickup", delivery, { actionId }),
    (error) => error.code === "conflict",
  );

  // Enforce maxRecordsPerType cap.
  for (let i = 1; i < CONSTRAINTS.maxRecordsPerType; i += 1) {
    await s.run("supply", { name: `D${i}`, quantity: 1, lat: 19, lng: 72 });
  }
  await assert.rejects(
    s.run("supply", { name: "Overflow", quantity: 1, lat: 19, lng: 72 }),
    (error) => error.code === "invalid_input",
  );

  // Enforce memory store maxSessions cap.
  const capped = createHarness({ maxSessions: 1 });
  await capped.newSession();
  await assert.rejects(
    capped.newSession(),
    (error) => error.code === "unavailable",
  );

  // Verify route schematic default.
  const route = await service.route(s.sessionId, { id: delivery.id });
  assert.equal(route.mode, "schematic");
  assert.equal(route.points.length, 3);
});

test("roadRoute adapter success and schematic fallback", async () => {
  const working = createHarness({
    roadRoute: async (from, via, to) => ({
      mode: "road",
      distanceKm: 4.2,
      etaMinutes: 9,
      points: [from, via, to],
    }),
  });
  const ws = await working.newSession("shortage");
  const road = await working.service.route(ws.sessionId, {
    id: ws.initial.proposals[0].id,
  });
  assert.equal(road.mode, "road");
  assert.equal(road.distanceKm, 4.2);

  const failing = createHarness({
    roadRoute: async () => {
      throw new Error("router offline");
    },
  });
  const fs = await failing.newSession("shortage");
  const fallback = await failing.service.route(fs.sessionId, {
    id: fs.initial.proposals[0].id,
  });
  assert.equal(fallback.mode, "schematic");
  assert.equal(fallback.points.length, 3);
});

test("domain module runs directly in-process with zero I/O", () => {
  const state = createSessionState("shortage", 1000);
  const firstOffer = state.proposals[0];
  const delivery = applyOperation(state, "accept", {
    offerId: firstOffer.id,
    volunteerId: firstOffer.volunteerId,
    actionId: randomUUID(),
  });
  assert.equal(delivery.status, "Accepted");
  assertInvariants(state);
});

test("store contract: memory store and DynamoDB conditional conflict mapping", async () => {
  const mem = createMemoryStore({ now: () => 1000 });
  await mem.put("s1", { ok: true, expiresAt: 2000 }, -1);
  assert.equal((await mem.read("s1")).version, 0);
  await assert.rejects(
    mem.put("s1", { ok: false, expiresAt: 2000 }, -1),
    (error) => error.code === "conflict",
  );
  await assert.rejects(
    mem.put("s1", { ok: false, expiresAt: 2000 }, 5),
    (error) => error.code === "conflict",
  );

  class FakeGetCommand {
    constructor(input) {
      this.input = input;
    }
  }
  class FakePutCommand {
    constructor(input) {
      this.input = input;
    }
  }
  const fakeDynamo = {
    async send(command) {
      if (command instanceof FakeGetCommand) {
        return { Item: { state: { hello: "world" }, version: 3 } };
      }
      const err = new Error("conditional failed");
      err.name = "ConditionalCheckFailedException";
      throw err;
    },
  };
  const dynamo = await createDynamoStore("warmroute-test", {
    client: fakeDynamo,
    GetCommand: FakeGetCommand,
    PutCommand: FakePutCommand,
  });
  assert.deepEqual(await dynamo.read("s1"), {
    state: { hello: "world" },
    version: 3,
  });
  await assert.rejects(
    dynamo.put("s1", { expiresAt: 2000 }, 3),
    (error) => error.code === "conflict",
  );
});

test("frontend session client isolates route aborts, retry IDs, and 401 expiry", async () => {
  const memory = new Map();
  const storage = {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
    removeItem: (key) => memory.delete(key),
  };
  const seenActionIds = [];
  let failAcceptWith500 = true;
  let routeAborted = false;
  let idCounter = 0;

  const client = createSessionClient({
    storage,
    makeId: () => `id-${(idCounter += 1)}`,
    transport: async (path, { body, signal }) => {
      if (path === "/session") {
        return {
          sessionId: "sess-1234",
          supplies: [],
          requests: [],
          volunteers: [],
          deliveries: [],
          proposals: [],
          reservePercent: 20,
          summary: {},
          constraints: CONSTRAINTS,
        };
      }
      if (path === "/route") {
        await new Promise((resolve) => setTimeout(resolve, 25));
        if (signal?.aborted) {
          routeAborted = true;
          const err = new Error("aborted");
          err.name = "AbortError";
          throw err;
        }
        return { id: body.id, mode: "schematic", points: [] };
      }
      if (path === "/accept") {
        seenActionIds.push(body.actionId);
        if (failAcceptWith500) {
          failAcceptWith500 = false;
          const err = new Error("temporary outage");
          err.status = 500;
          throw err;
        }
        return { dashboard: { sessionId: "sess-1234", constraints: CONSTRAINTS } };
      }
      if (path === "/dashboard") {
        const err = new Error("expired");
        err.status = 401;
        throw err;
      }
      throw new Error(`unexpected ${path}`);
    },
  });

  // StrictMode remount (init -> dispose -> init) must still finish initial load.
  const mount1 = client.actions.init();
  client.actions.dispose();
  await mount1;
  await client.actions.init();
  assert.equal(client.getSnapshot().sessionId, "sess-1234");

  // Retry after 500 reuses the same actionId; route preview never aborts mutation.
  const firstAccept = client.actions.deliveryAction("accept", "offer-1", "vol-1");
  const routeCall = client.actions.showRoute("offer-1");
  assert.equal(await firstAccept, false);
  await routeCall;
  assert.equal(routeAborted, false);
  assert.equal(await client.actions.deliveryAction("accept", "offer-1", "vol-1"), true);
  assert.deepEqual(seenActionIds, ["id-1", "id-1"]);

  // 401 on refresh clears session storage and sets expiry error.
  await client.actions.refresh();
  assert.equal(client.getSnapshot().sessionId, null);
  assert.equal(client.getSnapshot().errorInfo.status, 401);
});

test("frontend viewModel, formSpecs, and mapGeometry pure helpers", () => {
  const dash = projectDashboard({
    supplies: [{ id: "s1", name: "Depot", onHand: 50, reserved: 10, protected: 5 }],
    requests: [{ id: "r1", name: "Shelter", urgency: "High" }],
    volunteers: [{ id: "v1", name: "Driver" }],
    proposals: [{ id: "p1", supplyId: "s1", requestId: "r1", volunteerId: "v1", candidates: [] }],
    deliveries: [
      { id: "d1", supplyId: "s1", requestId: "r1", volunteerId: "v1", status: "Accepted" },
      { id: "d2", supplyId: "s1", requestId: "r1", volunteerId: "v1", status: "Cancelled" },
    ],
    summary: {},
    reservePercent: 20,
    constraints: CONSTRAINTS,
  });
  assert.equal(dash.ledgerRows[0].free, 35);
  assert.equal(dash.offers[0].supplyName, "Depot");
  assert.equal(dash.offers[0].candidates, null);
  assert.equal(dash.activeDeliveries.length, 1);
  assert.equal(dash.cancelledDeliveries.length, 1);
  assert.equal(dash.boardItems.length, 3);

  assert.deepEqual(
    parseRegisterPayload("request", { name: "S", quantity: "12", lat: "19", lng: "72", urgency: "" }),
    { name: "S", quantity: 12, lat: 19, lng: 72, urgency: "Normal" },
  );
  assert.deepEqual(parseIncreasePayload({ quantity: "5", urgency: "Critical" }), {
    quantity: 5,
    urgency: "Critical",
  });

  const spread = spreadMarkers([
    { id: "a", lat: 19, lng: 72 },
    { id: "b", lat: 19, lng: 72 },
  ]);
  assert.notDeepEqual(spread[0].displayPos, spread[1].displayPos);
});
