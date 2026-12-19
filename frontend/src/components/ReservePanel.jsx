import { useState } from "react";

export default function ReservePanel({
  summary,
  reservePercent,
  maxReservePercent,
  isPending,
  onChange,
}) {
  const [draftPercent, setDraftPercent] = useState(null);
  const activePercent = draftPercent ?? reservePercent;

  const saveReservePercent = async (event) => {
    event.preventDefault();
    const updated = await onChange(activePercent);
    if (updated) setDraftPercent(null);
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
          Reserve percentage: {activePercent}%
          <input
            type="range"
            min="0"
            max={maxReservePercent}
            value={activePercent}
            onChange={(event) => setDraftPercent(Number(event.target.value))}
          />
        </label>
        <button type="submit" disabled={isPending}>
          {isPending ? "Applying…" : "Apply reserve"}
        </button>
      </form>
      <div className="reservefacts">
        <span>
          Total stock <b>{summary.supply}</b>
        </span>
        <span>
          Reserved <b>{summary.reserved}</b>
        </span>
        <span>
          Protected <b>{summary.protected}</b>
        </span>
        <span>
          Free <b>{summary.free}</b>
        </span>
      </div>
    </section>
  );
}
