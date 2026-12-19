export default function InventoryLedger({ rows }) {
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
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td>
                <td>{row.onHand}</td>
                <td>{row.reserved}</td>
                <td>{row.protected}</td>
                <td>{row.free}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p className="empty">
            No stock registered yet. Add a collection point to begin.
          </p>
        )}
      </div>
    </section>
  );
}
