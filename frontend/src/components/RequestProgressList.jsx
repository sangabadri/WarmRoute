import { parseIncreasePayload } from "../formSpecs";

export default function RequestProgressList({
  requests,
  constraints,
  increasingIds,
  onIncrease,
}) {
  const submitIncrease = async (event, requestId) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const payload = parseIncreasePayload(
      Object.fromEntries(new FormData(formElement)),
    );
    const updated = await onIncrease(requestId, payload);
    if (updated) formElement.reset();
  };

  return (
    <section className="card">
      <h3>Request progress</h3>
      {!requests.length ? (
        <p className="empty">No shelter requests yet.</p>
      ) : (
        requests.map((request) => {
          const isUpdating = increasingIds.has(request.id);
          return (
            <article className="request-progress" key={request.id}>
              <p>
                <b>{request.name}</b> · {request.urgency} · requested{" "}
                {request.quantity} / reserved {request.reserved} / in transit{" "}
                {request.inTransit} / delivered {request.delivered}
                {request.reason ? ` · ${request.reason}` : ""}
              </p>
              <form
                className="increase-form"
                onSubmit={(event) => submitIncrease(event, request.id)}
              >
                <label className="field">
                  Add demand
                  <input
                    name="quantity"
                    type="number"
                    min="1"
                    max={constraints.maxQuantity}
                    step="1"
                    defaultValue="10"
                    required
                  />
                </label>
                <label className="field">
                  Updated urgency
                  <select
                    key={request.urgency}
                    name="urgency"
                    defaultValue={request.urgency}
                  >
                    {constraints.urgencies.map((urgency) => (
                      <option key={urgency}>{urgency}</option>
                    ))}
                  </select>
                </label>
                <button type="submit" disabled={isUpdating}>
                  Increase request
                </button>
                <button
                  type="button"
                  className="light"
                  disabled={isUpdating}
                  onClick={() =>
                    onIncrease(request.id, { quantity: 10, urgency: "Critical" })
                  }
                >
                  +10 Critical
                </button>
              </form>
            </article>
          );
        })
      )}
    </section>
  );
}
