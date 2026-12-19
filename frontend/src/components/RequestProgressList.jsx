export default function RequestProgressList({ data, mutate, pendingKey }) {
  const busy = Boolean(pendingKey);
  const urgencies = data?.constraints?.urgencies || [
    "Critical",
    "High",
    "Normal",
  ];

  const increaseRequest = async (event, requestId) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const formValues = new FormData(formElement);
    const updated = await mutate(
      "/requests/increase",
      {
        requestId,
        quantity: Number(formValues.get("quantity")),
        urgency: formValues.get("urgency"),
      },
      { key: `increase:${requestId}` },
    );
    if (updated) formElement.reset();
  };

  return (
    <section className="card">
      <h3>Request progress</h3>
      {!data?.requests?.length ? (
        <p className="empty">No shelter requests yet.</p>
      ) : (
        data.requests.map((request) => (
          <article className="request-progress" key={request.id}>
            <p>
              <b>{request.name}</b> · {request.urgency} · requested{" "}
              {request.quantity} / reserved {request.reserved} / in transit{" "}
              {request.inTransit} / delivered {request.delivered}
              {request.reason ? ` · ${request.reason}` : ""}
            </p>
            <form
              className="increase-form"
              onSubmit={(event) => increaseRequest(event, request.id)}
            >
              <label className="field">
                Add demand
                <input
                  name="quantity"
                  type="number"
                  min="1"
                  max={data?.constraints?.maxQuantity ?? 100000}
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
                  {urgencies.map((urgency) => (
                    <option key={urgency}>{urgency}</option>
                  ))}
                </select>
              </label>
              <button type="submit" disabled={busy}>
                Increase request
              </button>
              <button
                type="button"
                className="light"
                disabled={busy}
                onClick={() =>
                  mutate(
                    "/requests/increase",
                    {
                      requestId: request.id,
                      quantity: 10,
                      urgency: "Critical",
                    },
                    { key: `increase:${request.id}` },
                  )
                }
              >
                +10 Critical
              </button>
            </form>
          </article>
        ))
      )}
    </section>
  );
}
