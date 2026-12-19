import DeliveryCard from "./DeliveryCard";
import MapView from "./MapView";

export default function DeliveriesPage({
  data,
  items,
  busy,
  routeState,
  onReplan,
  onDeliveryAction,
  onShowRoute,
  onClearRoute,
}) {
  return (
    <>
      <div className="welcome">
        <div>
          <small className="eyebrow">DELIVERY BOARD</small>
          <h1>Offers &amp; active deliveries</h1>
        </div>
        <button type="button" disabled={busy.replanning} onClick={onReplan}>
          {busy.replanning ? "Refreshing…" : "Refresh offers"}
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
          {items.map((item) => (
            <DeliveryCard
              key={item.id}
              delivery={item}
              activeAction={busy.acting.get(item.id) || null}
              isLoadingRoute={busy.loadingRoute.has(item.id)}
              onAction={onDeliveryAction}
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
