import { useState } from "react";

export default function DeliveryCard({
  d,
  data,
  mutate,
  pendingKey,
  onShowRoute,
}) {
  const [selectedVolunteerId, setSelectedVolunteerId] = useState(d.volunteerId);

  const s = data.supplies.find((x) => x.id === d.supplyId);
  const r = data.requests.find((x) => x.id === d.requestId);
  const candidates =
    d.status === "Proposed" && d.candidates?.length ? d.candidates : null;

  const effectiveVolunteerId =
    candidates && candidates.some((c) => c.volunteerId === selectedVolunteerId)
      ? selectedVolunteerId
      : d.volunteerId;

  const selectedCandidate = candidates?.find(
    (c) => c.volunteerId === effectiveVolunteerId,
  );
  const v = data.volunteers.find((x) => x.id === effectiveVolunteerId);
  const distanceKm = selectedCandidate?.distanceKm ?? d.distanceKm;
  const etaMinutes = selectedCandidate?.etaMinutes ?? d.etaMinutes;
  const speedKmh = data?.constraints?.assumedSpeedKmh ?? 25;

  const busy = Boolean(pendingKey);
  const act = (path) =>
    mutate(
      path,
      { deliveryId: d.id, volunteerId: d.volunteerId },
      { key: `${path}:${d.id}`, useActionId: true },
    );

  return (
    <article className="delivery">
      <div className="deliveryhead">
        <div className="tags">
          <span className={`tag ${d.priority.toLowerCase()}`}>{d.priority}</span>
          {d.protectedUsed > 0 && (
            <span className="tag">Uses {d.protectedUsed} protected</span>
          )}
        </div>
        <span className="status">
          {d.status === "Proposed" ? "Proposed (not reserved)" : d.status}
        </span>
      </div>

      <h4>
        {s?.name || "Supply"} → {r?.name || "Shelter"}
      </h4>

      <p>
        {d.quantity} {d.quantity === 1 ? "unit" : "units"} ·{" "}
        {v?.name || "Volunteer"} · {distanceKm} km straight-line estimate ·
        about {etaMinutes} min at {speedKmh} km/h
      </p>

      {d.status === "Proposed" && candidates && candidates.length > 1 && (
        <label className="field">
          Volunteer ({candidates.length} eligible)
          <select
            value={effectiveVolunteerId}
            disabled={busy}
            onChange={(e) => setSelectedVolunteerId(e.target.value)}
          >
            {candidates.map((c) => (
              <option key={c.volunteerId} value={c.volunteerId}>
                {c.name} (cap {c.capacity}, {c.distanceKm} km, ~{c.etaMinutes} min)
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="actions">
        {d.status === "Proposed" && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              mutate(
                "/accept",
                { offerId: d.id, volunteerId: effectiveVolunteerId },
                { key: `accept:${d.id}`, useActionId: true },
              )
            }
          >
            {pendingKey === `accept:${d.id}` ? "Accepting…" : "Accept offer"}
          </button>
        )}

        {d.status === "Accepted" && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => act("/pickup")}
            >
              {pendingKey === `/pickup:${d.id}` ? "Confirming…" : "Confirm pickup"}
            </button>
            <button
              type="button"
              className="light"
              disabled={busy}
              onClick={() => act("/cancel")}
            >
              {pendingKey === `/cancel:${d.id}` ? "Cancelling…" : "Cancel"}
            </button>
          </>
        )}

        {d.status === "Picked Up" && (
          <button
            type="button"
            disabled={busy}
            onClick={() => act("/deliver")}
          >
            {pendingKey === `/deliver:${d.id}` ? "Confirming…" : "Confirm delivery"}
          </button>
        )}

        {onShowRoute && d.status !== "Cancelled" && (
          <button
            type="button"
            className="light"
            disabled={busy}
            onClick={() => onShowRoute(d.id)}
          >
            Show route
          </button>
        )}
      </div>
    </article>
  );
}
