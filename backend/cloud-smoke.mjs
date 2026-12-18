import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

export async function runHttpSmokeTests(apiBaseUrl) {
  apiBaseUrl = apiBaseUrl.replace(/\/$/, "");

  async function callApi(path, { method = "GET", sessionId, body } = {}) {
    const response = await fetch(`${apiBaseUrl}${path}`, {
      method,
      headers: {
        ...(body ? { "content-type": "application/json" } : {}),
        ...(sessionId ? { "x-session-id": sessionId } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

    const responseBody = await response.json();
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

  await expectStatus("/health", 200);
  console.log("PASS health endpoint");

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
  const cancelOffer = cancellation.proposals[0];
  await expectStatus("/accept", 200, {
    method: "POST",
    sessionId: cancellation.sessionId,
    body: {
      offerId: cancelOffer.id,
      volunteerId: cancelOffer.volunteerId,
      actionId: randomUUID(),
    },
  });
  let cancellationDashboard = await expectStatus("/dashboard", 200, {
    sessionId: cancellation.sessionId,
  });
  const cancelledDelivery = cancellationDashboard.deliveries[0];
  await expectStatus("/cancel", 200, {
    method: "POST",
    sessionId: cancellation.sessionId,
    body: actionBody(cancelledDelivery),
  });
  cancellationDashboard = await expectStatus("/dashboard", 200, {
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

  const normalOffer = surplus.proposals[0];
  await expectStatus("/accept", 200, {
    method: "POST",
    sessionId: surplus.sessionId,
    body: {
      offerId: normalOffer.id,
      volunteerId: normalOffer.volunteerId,
      actionId: randomUUID(),
    },
  });
  let surplusDashboard = await expectStatus("/dashboard", 200, {
    sessionId: surplus.sessionId,
  });
  const normalDelivery = surplusDashboard.deliveries[0];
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

  surplusDashboard = await expectStatus("/dashboard", 200, {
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
  await expectStatus("/accept", 200, {
    method: "POST",
    sessionId: surplus.sessionId,
    body: {
      offerId: criticalOffer.id,
      volunteerId: criticalOffer.volunteerId,
      actionId: randomUUID(),
    },
  });
  surplusDashboard = await expectStatus("/dashboard", 200, {
    sessionId: surplus.sessionId,
  });
  assert.equal(surplusDashboard.supplies[0].reserved, 25);
  assert.equal(surplusDashboard.summary.protected, 25);
  assert.equal(surplusDashboard.summary.free, 0);
  console.log("PASS emergency reserve and Critical reserve access");

  const increaseSession = await createSession("shortage");
  const increaseOffer = increaseSession.proposals[0];
  await expectStatus("/accept", 200, {
    method: "POST",
    sessionId: increaseSession.sessionId,
    body: {
      offerId: increaseOffer.id,
      volunteerId: increaseOffer.volunteerId,
      actionId: randomUUID(),
    },
  });
  let increaseDashboard = await expectStatus("/dashboard", 200, {
    sessionId: increaseSession.sessionId,
  });
  const inTransitDelivery = increaseDashboard.deliveries[0];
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
  increaseDashboard = await expectStatus("/dashboard", 200, {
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
