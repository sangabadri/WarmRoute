import DeliveryCard from "./DeliveryCard";

export default function VolunteerDeliveries({
  data,
  mutate,
  pendingKey,
  onShowRoute,
}) {
  const activeDeliveries = (data?.deliveries || []).filter(
    (d) => d.status !== "Cancelled",
  );

  return (
    <>
      <section className="card">
        <h3>Delivery opportunities</h3>
        {!data?.proposals?.length ? (
          <p className="empty">No feasible uncommitted offers right now.</p>
        ) : (
          <div className="deliverygrid">
            {data.proposals.map((p) => (
              <DeliveryCard
                key={p.id}
                d={p}
                data={data}
                mutate={mutate}
                pendingKey={pendingKey}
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
            {activeDeliveries.map((d) => (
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
        </section>
      )}
    </>
  );
}
