import MapView from "./MapView";
import ReservePanel from "./ReservePanel";
import InventoryLedger from "./InventoryLedger";

export default function OverviewPage({
  data,
  mutate,
  pendingKey,
  routeState,
  onClearRoute,
}) {
  const s = data?.summary || {};
  const comparison = s.priorityVsFifo;

  return (
    <>
      <div className="welcome">
        <div>
          <small className="eyebrow">COORDINATION OVERVIEW</small>
          <h1>Winter relief, coordinated.</h1>
          <p>
            Track supplies, requests, and deliveries across your network.
          </p>
        </div>
        <button
          type="button"
          disabled={Boolean(pendingKey)}
          onClick={() => mutate("/plan", {}, { key: "/plan" })}
        >
          {pendingKey === "/plan" ? "Replanning…" : "Replan allocations"}
        </button>
      </div>

      <div className="stats">
        {[
          ["Total supply", s.supply],
          ["Total requested", s.requested],
          ["Free inventory", s.free],
          ["Reserved", s.reserved],
          ["Protected", s.protected],
          ["In transit", s.inTransit],
          ["Delivered", s.delivered],
          ["Critical pending", s.criticalPending],
          ["Available volunteers", s.activeVolunteers],
          ["Active deliveries", s.activeDeliveries],
        ].map(([label, value]) => (
          <div className="stat card" key={label}>
            <small>{label}</small>
            <strong>{value || 0}</strong>
          </div>
        ))}
      </div>

      {comparison?.criticalPending > 0 && (
        <section className="card">
          <h3>Priority vs. FIFO insight</h3>
          <p>
            Urgency-first allocation offers <b>{comparison.priorityCritical}</b>{" "}
            units to Critical shelters first (drawing from{" "}
            <b>{comparison.protectedStock}</b> protected reserve if needed),
            compared to <b>{comparison.fifoCritical}</b> under arrival-order
            FIFO on free stock.
          </p>
        </section>
      )}

      <MapView
        data={data}
        routeState={routeState}
        onClearRoute={onClearRoute}
        showRadius
      />
      <ReservePanel
        data={data}
        pendingKey={pendingKey}
        onChange={(percent) =>
          mutate("/reserve", { percent }, { key: "/reserve" })
        }
      />
      <InventoryLedger data={data} />
    </>
  );
}
