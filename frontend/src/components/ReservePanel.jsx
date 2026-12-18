import { useEffect, useState } from "react";

export default function ReservePanel({ data, onChange }) {
  const s = data?.summary || {};
  const [reservePercent, setReservePercent] = useState(
    data?.reservePercent ?? 20,
  );

  useEffect(() => {
    setReservePercent(data?.reservePercent ?? 20);
  }, [data?.reservePercent]);

  const saveReservePercent = (event) => {
    event.preventDefault();
    onChange(reservePercent);
  };

  return (
    <section className="card reserve">
      <div>
        <small className="eyebrow">EMERGENCY RESERVE</small>
        <h3>Protect a supply buffer</h3>
        <p>
          Protected stock stays unavailable to High and Normal requests.
          Critical requests may use it.
        </p>
      </div>
      <form className="reserve-controls" onSubmit={saveReservePercent}>
        <label>
          Reserve percentage: {reservePercent}%
          <input
            type="range"
            min="0"
            max="30"
            value={reservePercent}
            onChange={(event) => setReservePercent(Number(event.target.value))}
          />
        </label>
        <button type="submit">Apply reserve</button>
      </form>
      <div className="reservefacts">
        <span>
          Total stock <b>{s.supply || 0}</b>
        </span>
        <span>
          Reserved <b>{s.reserved || 0}</b>
        </span>
        <span>
          Protected <b>{s.protected || 0}</b>
        </span>
        <span>
          Free <b>{s.free || 0}</b>
        </span>
      </div>
    </section>
  );
}
