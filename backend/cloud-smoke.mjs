import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

export async function runHttpSmokeTests(apiBaseUrl, options = {}) {
  apiBaseUrl = apiBaseUrl.replace(/\/$/, "");
  let authToken = options.token || process.env.SMOKE_TOKEN || "";
  const adminEmail =
    options.email || process.env.SMOKE_EMAIL || process.env.ADMIN_EMAIL || "";
  const adminPassword =
    options.password ||
    process.env.SMOKE_PASSWORD ||
    process.env.ADMIN_PASSWORD ||
    "";

  async function callApi(
    path,
    { method = "GET", sessionId, body, auth = true } = {},
  ) {
    const response = await fetch(`${apiBaseUrl}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(sessionId ? { "x-session-id": sessionId } : {}),
        ...(auth && authToken ? { authorization: `Bearer ${authToken}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    const contentType = response.headers.get("content-type") || "";
    const responseBody = contentType.includes("application/json")
      ? await response.json()
      : { error: (await response.text()).slice(0, 160) };
    return { status: response.status, body: responseBody };
  }

  async function expectStatus(path, expectedStatus, options) {
    const result = await callApi(path, options);
    assert.equal(
      result.status,
      expectedStatus,
      `${path} returned ${result.status}: ${JSON.stringify(result.body)}`,
    );
    return result.body;
  }

  async function createSession(fixture) {
    return expectStatus("/session", 201, {
      method: "POST",
      body: { fixture },
    });
  }

  function actionBody(delivery, extra = {}) {
    return {
      deliveryId: delivery.id,
      volunteerId: delivery.volunteerId,
      actionId: randomUUID(),
      ...extra,
    };
  }

  function acceptOffer(sessionId, offer, volunteerId = offer.volunteerId) {
    return expectStatus("/accept", 200, {
      method: "POST",
      sessionId,
      body: {
        offerId: offer.id,
        volunteerId,
        actionId: randomUUID(),
      },
    });
  }

  async function acceptAndGetDelivery(sessionId, offer) {
    await acceptOffer(sessionId, offer);
    const dashboard = await expectStatus("/dashboard", 200, { sessionId });
    return dashboard.deliveries.find((delivery) => delivery.offerId === offer.id);
  }

  await expectStatus("/health", 200, { auth: false });
  console.log("PASS health endpoint");

  assert.equal((await callApi("/dashboard", { auth: false })).status, 401);
  if (!authToken) {
    if (!adminEmail || !adminPassword) {
      throw new Error(
        "Set ADMIN_EMAIL and ADMIN_PASSWORD (or SMOKE_TOKEN) to run authenticated smoke tests",
      );
    }
    const signIn = await expectStatus("/auth/signin", 200, {
      method: "POST",
      auth: false,
      body: { email: adminEmail, password: adminPassword },
    });
    authToken = signIn.token;
  }
  console.log("PASS authentication guard and admin sign-in");

  const shortage = await createSession("shortage");
  assert.equal(shortage.supplies[0].onHand, 60);
  assert.equal(shortage.proposals[0].priority, "Critical");
  assert.equal(shortage.proposals[0].quantity, 40);
  const highPriorityUnits = shortage.proposals
    .filter((proposal) => proposal.priority === "High")
    .reduce((total, proposal) => total + proposal.quantity, 0);
  assert.equal(shortage.proposals[0].quantity + highPriorityUnits, 60);
  console.log("PASS shortage fixture and priority allocation");

  const competingOffer = shortage.proposals[0];
  const alternateVolunteer = shortage.volunteers.find(
    (volunteer) =>
      volunteer.id !== competingOffer.volunteerId &&
      volunteer.capacity >= competingOffer.quantity,
  );
  assert(alternateVolunteer, "Fixture needs a second feasible volunteer");
  const claimBodies = [competingOffer.volunteerId, alternateVolunteer.id].map(
    (volunteerId) => ({
      offerId: competingOffer.id,
      volunteerId,
      actionId: randomUUID(),
    }),
  );

  const competingClaims = await Promise.all(
    claimBodies.map((body) =>
      callApi("/accept", {
        method: "POST",
        sessionId: shortage.sessionId,
        body,
      }),
    ),
  );

  assert.deepEqual(
    competingClaims.map((claim) => claim.status).sort(),
    [200, 409],
  );

  let shortageDashboard = await expectStatus("/dashboard", 200, {
    sessionId: shortage.sessionId,
  });
  assert.equal(shortageDashboard.deliveries.length, 1);
  assert(
    shortageDashboard.supplies[0].reserved <=
      shortageDashboard.supplies[0].onHand,
  );

  const acceptedDelivery = shortageDashboard.deliveries[0];
  const pickupBody = actionBody(acceptedDelivery);
  await expectStatus("/pickup", 200, {
    method: "POST",
    sessionId: shortage.sessionId,
    body: pickupBody,
  });
  await expectStatus("/pickup", 409, {
    method: "POST",
    sessionId: shortage.sessionId,
    body: pickupBody,
  });
  await expectStatus("/deliver", 200, {
    method: "POST",
    sessionId: shortage.sessionId,
    body: actionBody(acceptedDelivery),
  });
  await expectStatus("/deliver", 409, {
    method: "POST",
    sessionId: shortage.sessionId,
    body: actionBody(acceptedDelivery),
  });

  shortageDashboard = await expectStatus("/dashboard", 200, {
    sessionId: shortage.sessionId,
  });
  assert.equal(
    shortageDashboard.requests.find(
      (request) => request.id === acceptedDelivery.requestId,
    ).delivered,
    40,
  );
  console.log("PASS competing claims and delivery lifecycle");

  const cancellation = await createSession("surplus");
  const cancelledDelivery = await acceptAndGetDelivery(
    cancellation.sessionId,
    cancellation.proposals[0],
  );
  await expectStatus("/cancel", 200, {
    method: "POST",
    sessionId: cancellation.sessionId,
    body: actionBody(cancelledDelivery),
  });
  const cancellationDashboard = await expectStatus("/dashboard", 200, {
    sessionId: cancellation.sessionId,
  });
  assert.equal(cancellationDashboard.supplies[0].reserved, 0);
  assert.equal(cancellationDashboard.requests[0].reserved, 0);
  assert.equal(cancellationDashboard.volunteers[0].available, true);
  assert(cancellationDashboard.proposals.length > 0);
  console.log("PASS pre-pickup cancellation and replanning");

  const surplus = await createSession("surplus");
  assert.equal(surplus.summary.protected, 30);
  assert.equal(surplus.summary.free, 120);

  const normalDelivery = await acceptAndGetDelivery(
    surplus.sessionId,
    surplus.proposals[0],
  );
  await expectStatus("/pickup", 200, {
    method: "POST",
    sessionId: surplus.sessionId,
    body: actionBody(normalDelivery),
  });
  await expectStatus("/deliver", 200, {
    method: "POST",
    sessionId: surplus.sessionId,
    body: actionBody(normalDelivery),
  });

  let surplusDashboard = await expectStatus("/dashboard", 200, {
    sessionId: surplus.sessionId,
  });
  assert.equal(surplusDashboard.supplies[0].onHand, 50);
  assert.equal(surplusDashboard.summary.protected, 30);
  assert.equal(surplusDashboard.summary.free, 20);

  await expectStatus("/requests", 200, {
    method: "POST",
    sessionId: surplus.sessionId,
    body: {
      name: "Emergency shelter",
      quantity: 25,
      urgency: "Critical",
      location: { lat: 17.395, lng: 78.4967 },
    },
  });
  surplusDashboard = await expectStatus("/dashboard", 200, {
    sessionId: surplus.sessionId,
  });
  const criticalOffer = surplusDashboard.proposals.find(
    (proposal) => proposal.priority === "Critical",
  );
  assert.equal(criticalOffer.quantity, 25);
  await acceptOffer(surplus.sessionId, criticalOffer);
  surplusDashboard = await expectStatus("/dashboard", 200, {
    sessionId: surplus.sessionId,
  });
  assert.equal(surplusDashboard.supplies[0].reserved, 25);
  assert.equal(surplusDashboard.summary.protected, 25);
  assert.equal(surplusDashboard.summary.free, 0);
  console.log("PASS emergency reserve and Critical reserve access");

  const increaseSession = await createSession("shortage");
  const inTransitDelivery = await acceptAndGetDelivery(
    increaseSession.sessionId,
    increaseSession.proposals[0],
  );
  await expectStatus("/pickup", 200, {
    method: "POST",
    sessionId: increaseSession.sessionId,
    body: actionBody(inTransitDelivery),
  });
  await expectStatus("/requests/increase", 200, {
    method: "POST",
    sessionId: increaseSession.sessionId,
    body: {
      requestId: inTransitDelivery.requestId,
      quantity: 10,
      urgency: "Critical",
    },
  });
  const increaseDashboard = await expectStatus("/dashboard", 200, {
    sessionId: increaseSession.sessionId,
  });
  assert.equal(increaseDashboard.deliveries[0].status, "Picked Up");
  assert.equal(
    increaseDashboard.requests.find(
      (request) => request.id === inTransitDelivery.requestId,
    ).inTransit,
    40,
  );
  console.log("PASS urgent demand increase while stock is in transit");

  const emptySession = await createSession("empty");
  assert.equal(emptySession.supplies.length, 0);
  assert.equal(emptySession.requests.length, 0);
  assert.equal(
    (
      await callApi("/dashboard", {
        sessionId: emptySession.sessionId,
      })
    ).body.supplies.length,
    0,
  );
  assert.equal((await callApi("/dashboard")).status, 401);
  assert.equal(
    (
      await callApi("/dashboard", {
        sessionId: shortage.sessionId,
      })
    ).body.supplies.length,
    1,
  );
  console.log("PASS empty fixture and session isolation");
  console.log("All HTTP smoke tests passed.");
}

const isRunningAsScript =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isRunningAsScript) {
  const apiBaseUrl = (
    process.argv[2] ||
    process.env.API_BASE_URL ||
    ""
  ).replace(/\/$/, "");

  if (!apiBaseUrl) {
    throw new Error(
      "Pass the API URL: node cloud-smoke.mjs http://127.0.0.1:3000",
    );
  }

  await runHttpSmokeTests(apiBaseUrl);
}
