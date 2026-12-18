import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
const icon = (color) =>
  L.divIcon({
    className: "pin-wrap",
    html: `<span class="pin ${color}"></span>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10],
  });
function Picker({ onPick }) {
  // Leaflet reports the clicked point; forms use it to fill latitude/longitude.
  useMapEvents({
    click(e) {
      onPick?.(e.latlng);
    },
  });
  return null;
}
export default function MapView({ data, onPick }) {
  const points = [
    ...(data?.supplies || []).map((x) => ({
      ...x,
      color: "green",
      kind: "Supply",
    })),
    ...(data?.requests || []).map((x) => ({
      ...x,
      color: x.urgency.toLowerCase(),
      kind: `${x.urgency} request`,
    })),
    ...(data?.volunteers || []).map((x) => ({
      ...x,
      color: "blue",
      kind: "Volunteer",
    })),
  ];
  const selected =
    data?.deliveries?.find((d) => d.id === data.selectedDelivery) ||
    data?.deliveries?.find(
      (d) => d.status === "Accepted" || d.status === "Picked Up",
    );
  // A dashed line represents a schematic straight-line route, not road routing.
  return (
    <MapContainer
      center={[39.5, -98.35]}
      zoom={4}
      scrollWheelZoom
      className="map"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Picker onPick={onPick} />
      {points.map((p) => (
        <Marker
          key={`${p.kind}-${p.id}`}
          position={[p.location.lat, p.location.lng]}
          icon={icon(p.color)}
        >
          <Popup>
            <b>{p.name}</b>
            <br />
            {p.kind}
          </Popup>
        </Marker>
      ))}
      {selected && (
        <Polyline
          positions={[
            [selected.pickup.lat, selected.pickup.lng],
            [selected.dropoff.lat, selected.dropoff.lng],
          ]}
          pathOptions={{ color: "#7950c8", dashArray: "8 8" }}
        >
          <Popup>Schematic route · straight-line estimate</Popup>
        </Polyline>
      )}
    </MapContainer>
  );
}
