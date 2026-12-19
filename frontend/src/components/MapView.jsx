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
import { projectMapGeometry } from "../mapGeometry";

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
    click(event) {
      onPick?.(event.latlng);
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

    map.fitBounds(L.latLngBounds(coordinates), {
      padding: [36, 36],
      maxZoom: 14,
    });
  }, [boundsKey, coordinates, map]);

  return null;
}

export default function MapView({
  data,
  onPick,
  selectedPin,
  routeState,
  onClearRoute,
  showRadius = false,
}) {
  const { pins, radii, polyline, routeSummary, boundsKey, boundsCoordinates } =
    useMemo(
      () => projectMapGeometry({ data, routeState, showRadius }),
      [data, routeState, showRadius],
    );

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

        {radii.map((radius) => (
          <Circle
            key={`radius-${radius.id}`}
            center={radius.center}
            radius={radius.radiusMeters}
            pathOptions={{
              color: "#3c78c4",
              weight: 1,
              dashArray: "4 4",
              fillOpacity: 0.04,
            }}
          />
        ))}

        {pins.map((pin) => (
          <Marker
            key={`${pin.kind}-${pin.id}`}
            position={pin.displayPos}
            icon={PIN_ICONS[pin.color] || PIN_ICONS.normal}
            alt={`${pin.kind}: ${pin.name}`}
          >
            <Popup>
              <b>{pin.name}</b>
              <br />
              {pin.kind}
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

        {polyline && (
          <Polyline
            positions={polyline}
            pathOptions={{
              color: "#7950c8",
              weight: 4,
              dashArray: routeSummary.isRoad ? undefined : "8 8",
            }}
          >
            <Popup>
              {routeSummary.isRoad
                ? "Road route"
                : "Schematic route · straight-line estimate"}
            </Popup>
          </Polyline>
        )}
      </MapContainer>

      {routeSummary && (
        <div className="route-bar">
          <span>
            {routeSummary.label}: <b>{routeSummary.distanceKm} km</b> ·{" "}
            <b>{routeSummary.etaMinutes} min</b>
            {routeSummary.speedNote}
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
