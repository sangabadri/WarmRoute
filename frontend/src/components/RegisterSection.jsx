import { useState } from "react";
import MapView from "./MapView";

function getRegisterConfig(constraints = {}) {
  const maxNameLength = constraints.maxNameLength ?? 120;
  const maxQuantity = constraints.maxQuantity ?? 100000;
  const maxRadiusKm = constraints.maxRadiusKm ?? 1000;

  return {
    "Supply Provider": {
      path: "/supplies",
      submitLabel: "Add supply",
      fields: [
        { name: "name", label: "Collection point", type: "text", maxLength: maxNameLength },
        { name: "quantity", label: "Quantity", type: "number", min: 1, max: maxQuantity, step: "1" },
      ],
    },
    Requester: {
      path: "/requests",
      submitLabel: "Add request",
      hasUrgencyAndReason: true,
      fields: [
        { name: "name", label: "Shelter name", type: "text", maxLength: maxNameLength },
        { name: "quantity", label: "Quantity", type: "number", min: 1, max: maxQuantity, step: "1" },
      ],
    },
    Volunteer: {
      path: "/volunteers",
      submitLabel: "Add volunteer",
      fields: [
        { name: "name", label: "Volunteer name", type: "text", maxLength: maxNameLength },
        { name: "capacity", label: "Capacity", type: "number", min: 1, max: maxQuantity, step: "1" },
        { name: "radiusKm", label: "Radius km", type: "number", min: 0.5, max: maxRadiusKm, step: "0.5" },
      ],
    },
  };
}

export default function RegisterSection({
  page,
  data,
  mutate,
  pendingKey,
  routeState,
  onClearRoute,
}) {
  const [coords, setCoords] = useState({ lat: "", lng: "" });
  const config = getRegisterConfig(data?.constraints)[page];
  if (!config) return null;

  const selectedPin =
    coords.lat !== "" &&
    coords.lng !== "" &&
    Number.isFinite(Number(coords.lat)) &&
    Number.isFinite(Number(coords.lng))
      ? { lat: Number(coords.lat), lng: Number(coords.lng) }
      : null;

  const submit = async (event) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = Object.fromEntries(new FormData(formElement));
    for (const key of ["quantity", "capacity", "radiusKm", "lat", "lng"]) {
      if (form[key]) form[key] = Number(form[key]);
    }
    if (config.hasUrgencyAndReason) {
      form.urgency = form.urgency || "Normal";
    }

    const updated = await mutate(config.path, form, { key: config.path });
    if (updated) {
      formElement.reset();
      setCoords({ lat: "", lng: "" });
    }
  };

  return (
    <div className="columns">
      <section className="card">
        <small className="eyebrow">REGISTER</small>
        <h3>{page}</h3>
        <p>Click the map to fill location coordinates.</p>
        <form onSubmit={submit}>
          {config.fields.map((field) => (
            <label className="field" key={field.name}>
              {field.label}
              <input
                name={field.name}
                type={field.type}
                min={field.min}
                max={field.max}
                step={field.step}
                maxLength={field.maxLength}
                required
              />
            </label>
          ))}
          {[
            { name: "lat", label: "Latitude", min: -90, max: 90 },
            { name: "lng", label: "Longitude", min: -180, max: 180 },
          ].map((coordField) => (
            <label className="field" key={coordField.name}>
              {coordField.label}
              <input
                name={coordField.name}
                type="number"
                step="any"
                min={coordField.min}
                max={coordField.max}
                value={coords[coordField.name]}
                onChange={(e) =>
                  setCoords((prev) => ({
                    ...prev,
                    [coordField.name]: e.target.value,
                  }))
                }
                required
              />
            </label>
          ))}
          {config.hasUrgencyAndReason && (
            <>
              <label className="field">
                Urgency
                <select name="urgency" defaultValue="Normal">
                  {(data?.constraints?.urgencies || ["Critical", "High", "Normal"]).map(
                    (urgency) => (
                      <option key={urgency}>{urgency}</option>
                    ),
                  )}
                </select>
              </label>
              <label className="field">
                Reason
                <input
                  name="reason"
                  maxLength={data?.constraints?.maxReasonLength ?? 280}
                />
              </label>
            </>
          )}
          <button type="submit" disabled={Boolean(pendingKey)}>
            {config.submitLabel}
          </button>
        </form>
      </section>
      <MapView
        data={data}
        selectedPin={selectedPin}
        routeState={routeState}
        onClearRoute={onClearRoute}
        showRadius={page === "Volunteer"}
        onPick={(p) =>
          setCoords({ lat: p.lat.toFixed(5), lng: p.lng.toFixed(5) })
        }
      />
    </div>
  );
}
