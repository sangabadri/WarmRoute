import { randomUUID } from "node:crypto";
import { HttpError } from "./validation.mjs";

export function addSyntheticFixture(state, fixtureName) {
  const timestamp = new Date().toISOString();

  const addSupply = (name, quantity, lat, lng) => {
    state.supplies.push({
      id: randomUUID(),
      name,
      location: { lat, lng },
      createdAt: timestamp,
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
      createdAt: timestamp,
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
      createdAt: timestamp,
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
}
