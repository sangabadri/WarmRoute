import MapView from "./MapView";
import ReservePanel from "./ReservePanel";
import InventoryLedger from "./InventoryLedger";
import DeliveryCard from "./DeliveryCard";
const fields = {
  "Supply Provider": [
    ["Collection point", "name"],
    ["Quantity", "quantity"],
    ["Latitude", "lat"],
    ["Longitude", "lng"],
  ],
  Requester: [
    ["Shelter name", "name"],
    ["Quantity", "quantity"],
    ["Latitude", "lat"],
    ["Longitude", "lng"],
  ],
  Volunteer: [
    ["Volunteer name", "name"],
    ["Capacity", "capacity"],
    ["Radius km", "radiusKm"],
    ["Latitude", "lat"],
    ["Longitude", "lng"],
  ],
};
export default function Dashboard({ page, data, mutate, error }) {
  const submit = async (e) => {
    e.preventDefault();
    const formElement = e.currentTarget;

    // Form values start as strings. Convert numeric fields before sending JSON.
    const form = Object.fromEntries(new FormData(e.currentTarget));
    for (const k of ["quantity", "capacity", "radiusKm", "lat", "lng"])
      if (form[k]) form[k] = Number(form[k]);
    const path =
      page === "Supply Provider"
        ? "/supplies"
        : page === "Requester"
          ? "/requests"
          : "/volunteers";
    if (page === "Requester") form.urgency = form.urgency || "Normal";

    // mutate posts to the API and refreshes the shared dashboard state.
    const updated = await mutate(path, form);
    if (updated) formElement.reset();
  };

  const increaseRequest = async (e, requestId) => {
    e.preventDefault();
    const formElement = e.currentTarget;
    const formValues = new FormData(formElement);

    const updated = await mutate("/requests/increase", {
      requestId,
      quantity: Number(formValues.get("quantity")),
      urgency: formValues.get("urgency"),
    });

    if (updated) formElement.reset();
  };
  const s = data?.summary || {};
  return (
    <main className="content">
      {error && <div className="alert">{error}</div>}
      {page === "Overview" && (
        <>
          <div className="welcome">
            <div>
              <small className="eyebrow">COORDINATION OVERVIEW</small>
              <h1>Winter relief, coordinated.</h1>
              <p>
                Track supplies, requests, and deliveries across your network.
              </p>
            </div>
            <button onClick={() => mutate("/plan", {})}>
              Replan allocations
            </button>
          </div>
          <div className="stats">
            {[
              ["Total supply", s.supply],
              ["Total requested", s.requested],
              ["Free inventory", s.free],
              ["Reserved", s.reserved],
              ["Protected", s.protected],
              ["In transit", s.inTransit],
              ["Delivered", s.delivered],
              ["Critical pending", s.criticalPending],
              ["Available volunteers", s.activeVolunteers],
              ["Active deliveries", s.activeDeliveries],
            ].map(([a, b]) => (
              <div className="stat card" key={a}>
                <small>{a}</small>
                <strong>{b || 0}</strong>
              </div>
            ))}
          </div>
          <MapView data={data} />
          <ReservePanel
            data={data}
            onChange={(percent) => mutate("/reserve", { percent })}
          />
          <InventoryLedger data={data} />
        </>
      )}
      {fields[page] && (
        <div className="columns">
          <section className="card">
            <small className="eyebrow">REGISTER</small>
            <h3>{page}</h3>
            <p>Click the map to fill location coordinates.</p>
            <form onSubmit={submit}>
              {fields[page].map(([label, key]) => (
                <label className="field" key={key}>
                  {label}
                  <input
                    name={key}
                    type={
                      [
                        "quantity",
                        "capacity",
                        "radiusKm",
                        "lat",
                        "lng",
                      ].includes(key)
                        ? "number"
                        : "text"
                    }
                    step="any"
                    required
                  />
                </label>
              ))}
              {page === "Requester" && (
                <>
                  <label className="field">
                    Urgency
                    <select name="urgency">
                      <option>Normal</option>
                      <option>High</option>
                      <option>Critical</option>
                    </select>
                  </label>
                  <label className="field">
                    Reason
                    <input name="reason" />
                  </label>
                </>
              )}
              <button>
                Add{" "}
                {page === "Requester"
                  ? "request"
                  : page === "Volunteer"
                    ? "volunteer"
                    : "supply"}
              </button>
            </form>
          </section>
          <MapView
            data={data}
            onPick={(p) => {
              const f = document.querySelector("form");
              if (f) {
                f.elements.lat.value = p.lat.toFixed(5);
                f.elements.lng.value = p.lng.toFixed(5);
              }
            }}
          />
        </div>
      )}
      {page === "Inventory" && (
        <>
          <ReservePanel
            data={data}
            onChange={(percent) => mutate("/reserve", { percent })}
          />
          <InventoryLedger data={data} />
          <MapView data={data} />
        </>
      )}
      {page === "Deliveries" && (
        <>
          <div className="welcome">
            <div>
              <small className="eyebrow">DELIVERY BOARD</small>
              <h1>Offers & active deliveries</h1>
            </div>
            <button onClick={() => mutate("/plan", {})}>Refresh offers</button>
          </div>
          <div className="deliverygrid">
            {[...(data?.proposals || []), ...(data?.deliveries || [])].map(
              (d) => (
                <div key={d.id}>
                  {d.status === "Proposed" ? (
                    <article className="delivery">
                      <div className="deliveryhead">
                        <span className={`tag ${d.priority.toLowerCase()}`}>
                          {d.priority}
                        </span>
                        <span className="status">Proposed offer</span>
                      </div>
                      <h4>
                        {data.supplies.find((x) => x.id === d.supplyId)?.name} →{" "}
                        {data.requests.find((x) => x.id === d.requestId)?.name}
                      </h4>
                      <p>
                        {d.quantity} units ·{" "}
                        {
                          data.volunteers.find((x) => x.id === d.volunteerId)
                            ?.name
                        }{" "}
                        · {d.distanceKm} km straight-line · about {d.etaMinutes}{" "}
                        min at 25 km/h
                      </p>
                      <button
                        onClick={() =>
                          mutate("/accept", {
                            offerId: d.id,
                            volunteerId: d.volunteerId,
                            actionId: crypto.randomUUID(),
                          })
                        }
                      >
                        Accept offer
                      </button>
                    </article>
                  ) : (
                    <DeliveryCard d={d} data={data} mutate={mutate} />
                  )}
                </div>
              ),
            )}
          </div>
          <p className="note">
            Offers are greedy, explainable proposals, not reservations or
            globally optimal routes. Routes shown on the map are schematic
            straight-line routes.
          </p>
        </>
      )}
      {page === "Requester" && (
        <section className="card">
          <h3>Request progress</h3>
          {data?.requests?.map((request) => (
            <article className="request-progress" key={request.id}>
              <p>
                {request.name} · {request.urgency} · requested{" "}
                {request.quantity} / reserved {request.reserved} / in transit{" "}
                {request.inTransit} / delivered {request.delivered}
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
                    step="1"
                    required
                  />
                </label>
                <label className="field">
                  Updated urgency
                  <select name="urgency" defaultValue={request.urgency}>
                    <option>Normal</option>
                    <option>High</option>
                    <option>Critical</option>
                  </select>
                </label>
                <button>Increase request</button>
              </form>
            </article>
          ))}
        </section>
      )}
      {page === "Supply Provider" && <InventoryLedger data={data} />}{" "}
      {page === "Volunteer" && (
        <section className="card">
          <h3>Delivery opportunities</h3>
          {data?.proposals?.map((p) => (
            <DeliveryCard key={p.id} d={p} data={data} mutate={mutate} />
          ))}
        </section>
      )}
    </main>
  );
}
