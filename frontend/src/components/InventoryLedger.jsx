export default function InventoryLedger({ data }) {
  return (
    <section className="card">
      <div className="sectiontitle">
        <div>
          <small className="eyebrow">STOCK POSITION</small>
          <h3>Inventory ledger</h3>
        </div>
      </div>
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Collection point</th>
              <th>On hand</th>
              <th>Reserved</th>
              <th>Protected</th>
              <th>Free</th>
            </tr>
          </thead>
          <tbody>
            {data?.supplies?.map((s) => (
              <tr key={s.id}>
                <td>{s.name}</td>
                <td>{s.onHand}</td>
                <td>{s.reserved}</td>
                <td>{s.protected}</td>
                <td>{s.onHand - s.reserved - s.protected}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data?.supplies?.length && (
          <p className="empty">
            No stock registered yet. Add a collection point to begin.
          </p>
        )}
      </div>
    </section>
  );
}
