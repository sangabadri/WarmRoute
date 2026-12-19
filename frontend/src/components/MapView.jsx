import { useEffect, useMemo, useRef } from "react";
import {
  Circle,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

const DEFAULT_CENTER = [18.2, 75.6];
const DEFAULT_ZOOM = 6;

const PIN_ICONS = Object.fromEntries(
  ["green", "critical", "high", "normal", "blue", "selected"].map((color) => [
    color,
    L.divIcon({
      className: "pin-wrap",
      html: `<span class="pin ${color}"></span>`,
      iconSize: [20, 20],
      iconAnchor: [10, 10],
    }),
  ]),
);

function Picker({ onPick }) {
  useMapEvents({
    click(e) {
      onPick?.(e.latlng);
    },
  });
  return null;
}

function FitBounds({ boundsKey, coordinates }) {
  const map = useMap();
  const lastKeyRef = useRef("");

  useEffect(() => {
    if (!coordinates.length || boundsKey === lastKeyRef.current) return;
    lastKeyRef.current = boundsKey;

    if (coordinates.length === 1) {
      map.setView(coordinates[0], 13);
      return;
    }

    map.fitBounds(L.latLngBounds(coordinates), { padding: [36, 36], maxZoom: 14 });
  }, [boundsKey, coordinates, map]);

  return null;
}

/** Spread overlapping markers at identical coordinates so each pin remains clickable. */
function spreadMarkers(items) {
  const buckets = new Map();
  for (const item of items) {
    const key = `${item.location.lat.toFixed(4)}:${item.location.lng.toFixed(4)}`;
    const group = buckets.get(key) || [];
    group.push(item);
    buckets.set(key, group);
  }

  const out = [];
  for (const group of buckets.values()) {
    group.forEach((item, index) => {
      if (group.length === 1) {
        out.push({ ...item, displayPos: [item.location.lat, item.location.lng] });
        return;
      }
      const angle = (2 * Math.PI * index) / group.length;
      const offset = 0.00045;
      out.push({
        ...item,
        displayPos: [
          item.location.lat + Math.sin(angle) * offset,
          item.location.lng + Math.cos(angle) * offset,
        ],
      });
    });
  }
  return out;
}

export default function MapView({
  data,
  onPick,
  selectedPin,
  routeState,
  onClearRoute,
  showRadius = false,
}) {
  const points = useMemo(() => {
    const raw = [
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
    return spreadMarkers(raw);
  }, [data]);

  const speedKmh = data?.constraints?.assumedSpeedKmh ?? 25;
  const polylinePoints = routeState?.points?.length
    ? routeState.points.map((p) => [p.lat, p.lng])
    : null;

  const boundsCoordinates = useMemo(
    () => points.map((p) => p.displayPos),
    [points],
  );
  const boundsKey = `${data?.sessionId || "none"}:${points.length}`;

  return (
    <div className="map-wrap">
      <MapContainer
        center={DEFAULT_CENTER}
        zoom={DEFAULT_ZOOM}
        scrollWheelZoom
        className="map"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Picker onPick={onPick} />
        <FitBounds boundsKey={boundsKey} coordinates={boundsCoordinates} />

        {showRadius &&
          (data?.volunteers || [])
            .filter((v) => v.available)
            .map((v) => (
              <Circle
                key={`radius-${v.id}`}
                center={[v.location.lat, v.location.lng]}
                radius={v.radiusKm * 1000}
                pathOptions={{
                  color: "#3c78c4",
                  weight: 1,
                  dashArray: "4 4",
                  fillOpacity: 0.04,
                }}
              />
            ))}

        {points.map((p) => (
          <Marker
            key={`${p.kind}-${p.id}`}
            position={p.displayPos}
            icon={PIN_ICONS[p.color] || PIN_ICONS.normal}
            alt={`${p.kind}: ${p.name}`}
          >
            <Popup>
              <b>{p.name}</b>
              <br />
              {p.kind}
            </Popup>
          </Marker>
        ))}

        {selectedPin && (
          <Marker
            position={[selectedPin.lat, selectedPin.lng]}
            icon={PIN_ICONS.selected}
            alt="Selected location"
          >
            <Popup>Selected location</Popup>
          </Marker>
        )}

        {polylinePoints && (
          <Polyline
            positions={polylinePoints}
            pathOptions={{
              color: "#7950c8",
              weight: 4,
              dashArray: routeState?.mode === "road" ? undefined : "8 8",
            }}
          >
            <Popup>
              {routeState?.mode === "road"
                ? "Road route"
                : "Schematic route · straight-line estimate"}
            </Popup>
          </Polyline>
        )}
      </MapContainer>

      {routeState && (
        <div className="route-bar">
          <span>
            {routeState.mode === "road"
              ? "Road route"
              : "Schematic straight-line route"}
            : <b>{routeState.distanceKm} km</b> · <b>{routeState.etaMinutes} min</b>
            {routeState.mode !== "road" ? ` at ${speedKmh} km/h` : ""}
          </span>
          {onClearRoute && (
            <button type="button" className="light" onClick={onClearRoute}>
              Clear route
            </button>
          )}
        </div>
      )}

      <div className="map-legend">
        <span>
          <i className="pin green" /> Supply
        </span>
        <span>
          <i className="pin critical" /> Critical
        </span>
        <span>
          <i className="pin high" /> High
        </span>
        <span>
          <i className="pin normal" /> Normal
        </span>
        <span>
          <i className="pin blue" /> Volunteer
        </span>
        {onPick && (
          <span>
            <i className="pin selected" /> Selected
          </span>
        )}
        <span>- - Schematic route</span>
      </div>
    </div>
  );
}
