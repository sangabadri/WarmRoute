import { useState } from "react";

export default function DeliveryCard({
  delivery,
  activeAction,
  isLoadingRoute,
  onAction,
  onShowRoute,
}) {
  const [selectedVolunteerId, setSelectedVolunteerId] = useState(null);
  const candidates = delivery.status === "Proposed" ? delivery.candidates : null;

  const effectiveVolunteerId =
    selectedVolunteerId &&
    candidates?.some((candidate) => candidate.volunteerId === selectedVolunteerId)
      ? selectedVolunteerId
      : delivery.volunteerId;

  const selectedCandidate = candidates?.find(
    (candidate) => candidate.volunteerId === effectiveVolunteerId,
  );
  const volunteerName = selectedCandidate?.name ?? delivery.volunteerName;
  const distanceKm = selectedCandidate?.distanceKm ?? delivery.distanceKm;
  const etaMinutes = selectedCandidate?.etaMinutes ?? delivery.etaMinutes;
  const isMutating = Boolean(activeAction);

  return (
    <article className="delivery">
      <div className="deliveryhead">
        <div className="tags">
          <span className={`tag ${delivery.priority.toLowerCase()}`}>
            {delivery.priority}
          </span>
          {delivery.protectedUsed > 0 && (
            <span className="tag">Uses {delivery.protectedUsed} protected</span>
          )}
        </div>
        <span className="status">
          {delivery.status === "Proposed"
            ? "Proposed (not reserved)"
            : delivery.status}
        </span>
      </div>

      <h4>
        {delivery.supplyName} → {delivery.requestName}
      </h4>

      <p>
        {delivery.quantity} {delivery.quantity === 1 ? "unit" : "units"} ·{" "}
        {volunteerName} · {distanceKm} km straight-line estimate · about{" "}
        {etaMinutes} min at {delivery.speedKmh} km/h
      </p>

      {candidates && candidates.length > 1 && (
        <label className="field">
          Volunteer ({candidates.length} eligible)
          <select
            value={effectiveVolunteerId}
            disabled={isMutating}
            onChange={(event) => setSelectedVolunteerId(event.target.value)}
          >
            {candidates.map((candidate) => (
              <option key={candidate.volunteerId} value={candidate.volunteerId}>
                {candidate.name} (cap {candidate.capacity},{" "}
                {candidate.distanceKm} km, ~{candidate.etaMinutes} min)
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="actions">
        {delivery.status === "Proposed" && (
          <button
            type="button"
            disabled={isMutating}
            onClick={() => onAction("accept", delivery.id, effectiveVolunteerId)}
          >
            {activeAction === "accept" ? "Accepting…" : "Accept delivery"}
          </button>
        )}

        {delivery.status === "Accepted" && (
          <>
            <button
              type="button"
              disabled={isMutating}
              onClick={() => onAction("pickup", delivery.id, delivery.volunteerId)}
            >
              {activeAction === "pickup" ? "Updating…" : "Mark picked up"}
            </button>
            <button
              type="button"
              className="light"
              disabled={isMutating}
              onClick={() => onAction("cancel", delivery.id, delivery.volunteerId)}
            >
              {activeAction === "cancel" ? "Cancelling…" : "Cancel"}
            </button>
          </>
        )}

        {delivery.status === "Picked Up" && (
          <button
            type="button"
            disabled={isMutating}
            onClick={() => onAction("deliver", delivery.id, delivery.volunteerId)}
          >
            {activeAction === "deliver" ? "Saving…" : "Mark delivery completed"}
          </button>
        )}

        {onShowRoute && delivery.status !== "Cancelled" && (
          <button
            type="button"
            className="light"
            disabled={isLoadingRoute}
            onClick={() => onShowRoute(delivery.id)}
          >
            {isLoadingRoute ? "Loading route…" : "Show route"}
          </button>
        )}
      </div>
    </article>
  );
}
