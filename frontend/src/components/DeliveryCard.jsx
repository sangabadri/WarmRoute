export default function DeliveryCard({ d, data, mutate }) {
  const v = data.volunteers.find((x) => x.id === d.volunteerId),
    s = data.supplies.find((x) => x.id === d.supplyId),
    r = data.requests.find((x) => x.id === d.requestId);
  const act = (path) =>
    mutate(path, {
      deliveryId: d.id,
      volunteerId: d.volunteerId,
      actionId: crypto.randomUUID(),
    });
  return (
    <article className="delivery">
      <div className="deliveryhead">
        <span className={`tag ${d.priority.toLowerCase()}`}>{d.priority}</span>
        <span className="status">{d.status}</span>
      </div>
      <h4>
        {s?.name || "Supply"} → {r?.name || "Shelter"}
      </h4>
      <p>
        {d.quantity} units · {v?.name || "Volunteer"} · {d.distanceKm} km
        straight-line estimate · about {d.etaMinutes} min at 25 km/h
      </p>
      <div className="actions">
        {d.status === "Proposed" && (
          <button
            onClick={() =>
              mutate("/accept", {
                offerId: d.id,
                volunteerId: d.volunteerId,
                actionId: crypto.randomUUID(),
              })
            }
          >
            Accept offer
          </button>
        )}
        {d.status === "Accepted" && (
          <>
            <button onClick={() => act("/pickup")}>Confirm pickup</button>
            <button className="light" onClick={() => act("/cancel")}>
              Cancel
            </button>
          </>
        )}
        {d.status === "Picked Up" && (
          <button onClick={() => act("/deliver")}>Confirm delivery</button>
        )}
      </div>
    </article>
  );
}
