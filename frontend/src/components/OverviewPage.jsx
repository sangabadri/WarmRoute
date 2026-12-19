import MapView from "./MapView";
import ReservePanel from "./ReservePanel";
import InventoryLedger from "./InventoryLedger";

export default function OverviewPage({
  data,
  view,
  busy,
  routeState,
  onReplan,
  onReserve,
  onClearRoute,
}) {
  const { summary, ledgerRows, reservePercent, constraints } = view;
  const comparison = summary.priorityVsFifo;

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
        <button type="button" disabled={busy.replanning} onClick={onReplan}>
          {busy.replanning ? "Replanning…" : "Replan allocations"}
        </button>
      </div>

      <div className="stats">
        {[
          ["Total supply", summary.supply],
          ["Total requested", summary.requested],
          ["Free inventory", summary.free],
          ["Reserved", summary.reserved],
          ["Protected", summary.protected],
          ["In transit", summary.inTransit],
          ["Delivered", summary.delivered],
          ["Critical pending", summary.criticalPending],
          ["Available volunteers", summary.activeVolunteers],
          ["Active deliveries", summary.activeDeliveries],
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
        summary={summary}
        reservePercent={reservePercent}
        maxReservePercent={constraints.maxReservePercent}
        isPending={busy.reserving}
        onChange={onReserve}
      />
      <InventoryLedger rows={ledgerRows} />
    </>
  );
}
