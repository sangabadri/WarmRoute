import { useMemo } from "react";
import { projectDashboard } from "../viewModel";
import DeliveriesPage from "./DeliveriesPage";
import InventoryLedger from "./InventoryLedger";
import MapView from "./MapView";
import OverviewPage from "./OverviewPage";
import RegisterSection from "./RegisterSection";
import RequestProgressList from "./RequestProgressList";
import ReservePanel from "./ReservePanel";
import VolunteerDeliveries from "./VolunteerDeliveries";

export default function Dashboard({ pageId, role, data, busy, routeState, actions }) {
  const view = useMemo(() => projectDashboard(data), [data]);

  const renderRegister = (entityType) => (
    <RegisterSection
      key={entityType}
      entityType={entityType}
      data={data}
      constraints={view.constraints}
      isSubmitting={busy.registering.has(entityType)}
      routeState={routeState}
      onRegister={(payload) => actions.register(entityType, payload)}
      onClearRoute={actions.clearRoute}
    />
  );

  let content;
  switch (pageId) {
    case "supply":
      content = (
        <>
          {renderRegister("supply")}
          <InventoryLedger rows={view.ledgerRows} />
        </>
      );
      break;
    case "request":
      content = (
        <>
          {renderRegister("request")}
          <RequestProgressList
            requests={view.requests}
            constraints={view.constraints}
            increasingIds={busy.increasing}
            onIncrease={actions.increaseRequest}
          />
        </>
      );
      break;
    case "volunteer":
      content = (
        <>
          {renderRegister("volunteer")}
          <VolunteerDeliveries
            offers={view.offers}
            activeDeliveries={view.activeDeliveries}
            busy={busy}
            onDeliveryAction={actions.deliveryAction}
            onShowRoute={actions.showRoute}
          />
        </>
      );
      break;
    case "inventory":
      content = (
        <>
          <ReservePanel
            summary={view.summary}
            reservePercent={view.reservePercent}
            maxReservePercent={view.constraints.maxReservePercent}
            isPending={busy.reserving}
            onChange={actions.setReserve}
          />
          <InventoryLedger rows={view.ledgerRows} />
          <MapView
            data={data}
            routeState={routeState}
            onClearRoute={actions.clearRoute}
          />
        </>
      );
      break;
    case "deliveries":
      content = (
        <DeliveriesPage
          data={data}
          items={view.boardItems}
          busy={busy}
          routeState={routeState}
          onReplan={actions.replan}
          onDeliveryAction={actions.deliveryAction}
          onShowRoute={actions.showRoute}
          onClearRoute={actions.clearRoute}
        />
      );
      break;
    case "overview":
    default:
      content = (
        <OverviewPage
          role={role}
          data={data}
          view={view}
          busy={busy}
          routeState={routeState}
          onReplan={actions.replan}
          onReserve={actions.setReserve}
          onClearRoute={actions.clearRoute}
        />
      );
  }

  return <main className="content">{content}</main>;
}
