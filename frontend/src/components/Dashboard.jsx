import DeliveriesPage from "./DeliveriesPage";
import InventoryLedger from "./InventoryLedger";
import MapView from "./MapView";
import OverviewPage from "./OverviewPage";
import RegisterSection from "./RegisterSection";
import RequestProgressList from "./RequestProgressList";
import ReservePanel from "./ReservePanel";
import VolunteerDeliveries from "./VolunteerDeliveries";

export default function Dashboard({
  page,
  data,
  mutate,
  pendingKey,
  routeState,
  onShowRoute,
  onClearRoute,
}) {
  return (
    <main className="content">
      {page === "Overview" && (
        <OverviewPage
          data={data}
          mutate={mutate}
          pendingKey={pendingKey}
          routeState={routeState}
          onClearRoute={onClearRoute}
        />
      )}

      {(page === "Supply Provider" ||
        page === "Requester" ||
        page === "Volunteer") && (
        <RegisterSection
          key={page}
          page={page}
          data={data}
          mutate={mutate}
          pendingKey={pendingKey}
          routeState={routeState}
          onClearRoute={onClearRoute}
        />
      )}

      {page === "Supply Provider" && <InventoryLedger data={data} />}

      {page === "Requester" && (
        <RequestProgressList
          data={data}
          mutate={mutate}
          pendingKey={pendingKey}
        />
      )}

      {page === "Volunteer" && (
        <VolunteerDeliveries
          data={data}
          mutate={mutate}
          pendingKey={pendingKey}
          onShowRoute={onShowRoute}
        />
      )}

      {page === "Inventory" && (
        <>
          <ReservePanel
            data={data}
            pendingKey={pendingKey}
            onChange={(percent) =>
              mutate("/reserve", { percent }, { key: "/reserve" })
            }
          />
          <InventoryLedger data={data} />
          <MapView
            data={data}
            routeState={routeState}
            onClearRoute={onClearRoute}
          />
        </>
      )}

      {page === "Deliveries" && (
        <DeliveriesPage
          data={data}
          mutate={mutate}
          pendingKey={pendingKey}
          routeState={routeState}
          onShowRoute={onShowRoute}
          onClearRoute={onClearRoute}
        />
      )}
    </main>
  );
}
