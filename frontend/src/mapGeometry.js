const SPREAD_OFFSET_DEG = 0.00045;

/** Spread overlapping markers at identical coordinates so each pin stays clickable. */
export function spreadMarkers(items) {
  const buckets = new Map();
  for (const item of items) {
    const key = `${item.lat.toFixed(4)}:${item.lng.toFixed(4)}`;
    const group = buckets.get(key) || [];
    group.push(item);
    buckets.set(key, group);
  }

  const out = [];
  for (const group of buckets.values()) {
    group.forEach((item, index) => {
      if (group.length === 1) {
        out.push({ ...item, displayPos: [item.lat, item.lng] });
        return;
      }
      const angle = (2 * Math.PI * index) / group.length;
      const cosLat = Math.max(0.2, Math.cos((item.lat * Math.PI) / 180));
      out.push({
        ...item,
        displayPos: [
          item.lat + Math.sin(angle) * SPREAD_OFFSET_DEG,
          item.lng + (Math.cos(angle) * SPREAD_OFFSET_DEG) / cosLat,
        ],
      });
    });
  }
  return out;
}

/** Project session records and optional route state into pure map geometry. */
export function projectMapGeometry({ data, routeState, showRadius = false }) {
  const rawPins = [
    ...(data?.supplies || []).map((item) => ({
      id: item.id,
      name: item.name,
      lat: item.location.lat,
      lng: item.location.lng,
      color: "green",
      kind: "Supply",
    })),
    ...(data?.requests || []).map((item) => ({
      id: item.id,
      name: item.name,
      lat: item.location.lat,
      lng: item.location.lng,
      color: item.urgency.toLowerCase(),
      kind: `${item.urgency} request`,
    })),
    ...(data?.volunteers || []).map((item) => ({
      id: item.id,
      name: item.name,
      lat: item.location.lat,
      lng: item.location.lng,
      color: "blue",
      kind: "Volunteer",
    })),
  ];

  const pins = spreadMarkers(rawPins);
  const radii = showRadius
    ? (data?.volunteers || [])
        .filter((volunteer) => volunteer.available)
        .map((volunteer) => ({
          id: volunteer.id,
          center: [volunteer.location.lat, volunteer.location.lng],
          radiusMeters: volunteer.radiusKm * 1000,
        }))
    : [];

  const polyline = routeState?.points?.length
    ? routeState.points.map((point) => [point.lat, point.lng])
    : null;
  const isRoadRoute = routeState?.mode === "road";
  const speedKmh = data.constraints.assumedSpeedKmh;

  const routeSummary = routeState
    ? {
        isRoad: isRoadRoute,
        label: isRoadRoute ? "Road route" : "Schematic straight-line route",
        distanceKm: routeState.distanceKm,
        etaMinutes: routeState.etaMinutes,
        speedNote: isRoadRoute ? "" : ` at ${speedKmh} km/h`,
      }
    : null;

  return {
    pins,
    radii,
    polyline,
    routeSummary,
    boundsKey: polyline
      ? `route:${routeState.id}`
      : `session:${data?.sessionId || "none"}`,
    boundsCoordinates: polyline || pins.map((pin) => pin.displayPos),
  };
}
