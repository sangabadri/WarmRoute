import DeliveryCard from "./DeliveryCard";
import MapView from "./MapView";

export default function DeliveriesPage({
  data,
  mutate,
  pendingKey,
  routeState,
  onShowRoute,
  onClearRoute,
}) {
  const items = [...(data?.proposals || []), ...(data?.deliveries || [])];

  return (
    <>
      <div className="welcome">
        <div>
          <small className="eyebrow">DELIVERY BOARD</small>
          <h1>Offers &amp; active deliveries</h1>
        </div>
        <button
          type="button"
          disabled={Boolean(pendingKey)}
          onClick={() => mutate("/plan", {}, { key: "/plan" })}
        >
          {pendingKey === "/plan" ? "Refreshing…" : "Refresh offers"}
        </button>
      </div>

      {!items.length ? (
        <section className="card">
          <p className="empty">
            No offers or deliveries yet. Add stock, requests, and volunteers, or
            load a demo session above.
          </p>
        </section>
      ) : (
        <div className="deliverygrid">
          {items.map((d) => (
            <DeliveryCard
              key={d.id}
              d={d}
              data={data}
              mutate={mutate}
              pendingKey={pendingKey}
              onShowRoute={onShowRoute}
            />
          ))}
        </div>
      )}

      {routeState && (
        <MapView
          data={data}
          routeState={routeState}
          onClearRoute={onClearRoute}
        />
      )}

      <p className="note">
        Offers are greedy, explainable proposals, not reservations or globally
        optimal routes. Routes shown on the map are schematic straight-line
        routes.
      </p>
    </>
  );
}
