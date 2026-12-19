import { useState } from "react";
import { COORD_FIELDS, REGISTER_SPECS, parseRegisterPayload } from "../formSpecs";
import MapView from "./MapView";

export default function RegisterSection({
  entityType,
  data,
  constraints,
  isSubmitting,
  routeState,
  onRegister,
  onClearRoute,
}) {
  const [coords, setCoords] = useState({ lat: "", lng: "" });
  const spec = REGISTER_SPECS[entityType];
  if (!spec) return null;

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
    const payload = parseRegisterPayload(
      entityType,
      Object.fromEntries(new FormData(formElement)),
    );
    const updated = await onRegister(payload);
    if (updated) {
      formElement.reset();
      setCoords({ lat: "", lng: "" });
    }
  };

  return (
    <div className="columns">
      <section className="card">
        <small className="eyebrow">REGISTER</small>
        <h3>{spec.title}</h3>
        <p>Click the map to fill location coordinates.</p>
        <form onSubmit={submit}>
          {spec.fields.map((field) => (
            <label className="field" key={field.name}>
              {field.label}
              <input
                name={field.name}
                type={field.type}
                min={field.min}
                max={field.maxKey ? constraints[field.maxKey] : undefined}
                step={field.step}
                maxLength={
                  field.maxLengthKey
                    ? constraints[field.maxLengthKey]
                    : undefined
                }
                required
              />
            </label>
          ))}
          {COORD_FIELDS.map((coordField) => (
            <label className="field" key={coordField.name}>
              {coordField.label}
              <input
                name={coordField.name}
                type="number"
                step="any"
                min={coordField.min}
                max={coordField.max}
                value={coords[coordField.name]}
                onChange={(event) =>
                  setCoords((prev) => ({
                    ...prev,
                    [coordField.name]: event.target.value,
                  }))
                }
                required
              />
            </label>
          ))}
          {spec.hasUrgencyAndReason && (
            <>
              <label className="field">
                Urgency
                <select name="urgency" defaultValue="Normal">
                  {constraints.urgencies.map((urgency) => (
                    <option key={urgency}>{urgency}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Reason
                <input name="reason" maxLength={constraints.maxReasonLength} />
              </label>
            </>
          )}
          <button type="submit" disabled={isSubmitting}>
            {spec.submitLabel}
          </button>
        </form>
      </section>
      <MapView
        data={data}
        selectedPin={selectedPin}
        routeState={routeState}
        onClearRoute={onClearRoute}
        showRadius={entityType === "volunteer"}
        onPick={(point) =>
          setCoords({ lat: point.lat.toFixed(5), lng: point.lng.toFixed(5) })
        }
      />
    </div>
  );
}
