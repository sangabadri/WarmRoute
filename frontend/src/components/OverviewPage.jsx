import MapView from "./MapView";
import ReservePanel from "./ReservePanel";
import InventoryLedger from "./InventoryLedger";

export default function OverviewPage({
  role,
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
  const isAdmin = role === "admin";
  const roleContent = {
    admin: {
      title: "Winter relief, coordinated.",
      description: "Monitor the full network and manage allocations and reserves.",
      stats: [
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
      ],
    },
    supplier: {
      title: "Supply network overview",
      description: "Review blanket stock and unmet shelter demand across the network.",
      stats: [
        ["Network supply", summary.supply],
        ["Free stock", summary.free],
        ["Shelter demand", summary.requested],
        ["Critical demand", summary.criticalPending],
      ],
    },
    requester: {
      title: "Shelter request overview",
      description: "Track blanket demand and the progress of requests across the network.",
      stats: [
        ["Shelter demand", summary.requested],
        ["Critical demand", summary.criticalPending],
        ["In transit", summary.inTransit],
        ["Delivered", summary.delivered],
      ],
    },
    volunteer: {
      title: "Volunteer delivery overview",
      description: "See delivery activity and the current needs across the network.",
      stats: [
        ["Available volunteers", summary.activeVolunteers],
        ["Active deliveries", summary.activeDeliveries],
        ["In transit", summary.inTransit],
        ["Critical demand", summary.criticalPending],
      ],
    },
  }[role] || {
    title: "Winter relief, coordinated.",
    description: "Track activity across your network.",
    stats: [],
  };

  return (
    <>
      <div className="welcome">
        <div>
          <small className="eyebrow">COORDINATION OVERVIEW</small>
          <h1>{roleContent.title}</h1>
          <p>{roleContent.description}</p>
        </div>
        {isAdmin && (
          <button type="button" disabled={busy.replanning} onClick={onReplan}>
            {busy.replanning ? "Replanning…" : "Replan allocations"}
          </button>
        )}
      </div>

      <div className="stats">
        {roleContent.stats.map(([label, value]) => (
          <div className="stat card" key={label}>
            <small>{label}</small>
            <strong>{value || 0}</strong>
          </div>
        ))}
      </div>

      {isAdmin && comparison?.criticalPending > 0 && (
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
      {isAdmin && (
        <>
          <ReservePanel
            summary={summary}
            reservePercent={reservePercent}
            maxReservePercent={constraints.maxReservePercent}
            isPending={busy.reserving}
            onChange={onReserve}
          />
          <InventoryLedger rows={ledgerRows} />
        </>
      )}
    </>
  );
}
