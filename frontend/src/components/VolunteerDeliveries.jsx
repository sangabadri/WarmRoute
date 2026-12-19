import DeliveryCard from "./DeliveryCard";

export default function VolunteerDeliveries({
  offers,
  activeDeliveries,
  busy,
  onDeliveryAction,
  onShowRoute,
}) {
  return (
    <>
      <section className="card">
        <h3>Delivery opportunities</h3>
        {!offers.length ? (
          <p className="empty">No feasible uncommitted offers right now.</p>
        ) : (
          <div className="deliverygrid">
            {offers.map((offer) => (
              <DeliveryCard
                key={offer.id}
                delivery={offer}
                activeAction={busy.acting.get(offer.id) || null}
                isLoadingRoute={busy.loadingRoute.has(offer.id)}
                onAction={onDeliveryAction}
                onShowRoute={onShowRoute}
              />
            ))}
          </div>
        )}
      </section>

      {activeDeliveries.length > 0 && (
        <section className="card">
          <h3>Active &amp; completed deliveries</h3>
          <div className="deliverygrid">
            {activeDeliveries.map((delivery) => (
              <DeliveryCard
                key={delivery.id}
                delivery={delivery}
                activeAction={busy.acting.get(delivery.id) || null}
                isLoadingRoute={busy.loadingRoute.has(delivery.id)}
                onAction={onDeliveryAction}
                onShowRoute={onShowRoute}
              />
            ))}
          </div>
        </section>
      )}
    </>
  );
}
