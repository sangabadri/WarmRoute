export const COORD_FIELDS = [
  { name: "lat", label: "Latitude", min: -90, max: 90 },
  { name: "lng", label: "Longitude", min: -180, max: 180 },
];

const NUMERIC_FIELDS = ["quantity", "capacity", "radiusKm", "lat", "lng"];

export const REGISTER_SPECS = {
  supply: {
    title: "Supply Provider",
    submitLabel: "Add supply",
    fields: [
      {
        name: "name",
        label: "Collection point",
        type: "text",
        maxLengthKey: "maxNameLength",
      },
      {
        name: "quantity",
        label: "Quantity",
        type: "number",
        min: 1,
        maxKey: "maxQuantity",
        step: "1",
      },
    ],
  },
  request: {
    title: "Requester",
    submitLabel: "Add request",
    hasUrgencyAndReason: true,
    fields: [
      {
        name: "name",
        label: "Shelter name",
        type: "text",
        maxLengthKey: "maxNameLength",
      },
      {
        name: "quantity",
        label: "Quantity",
        type: "number",
        min: 1,
        maxKey: "maxQuantity",
        step: "1",
      },
    ],
  },
  volunteer: {
    title: "Volunteer",
    submitLabel: "Add volunteer",
    fields: [
      {
        name: "name",
        label: "Volunteer name",
        type: "text",
        maxLengthKey: "maxNameLength",
      },
      {
        name: "capacity",
        label: "Capacity",
        type: "number",
        min: 1,
        maxKey: "maxQuantity",
        step: "1",
      },
      {
        name: "radiusKm",
        label: "Radius km",
        type: "number",
        min: 0.5,
        maxKey: "maxRadiusKm",
        step: "0.5",
      },
    ],
  },
};

export function parseRegisterPayload(entityType, entries) {
  const spec = REGISTER_SPECS[entityType];
  if (!spec) throw new Error(`Unknown registration type: ${entityType}`);

  const payload = { ...entries };
  for (const key of NUMERIC_FIELDS) {
    if (payload[key] !== undefined && payload[key] !== "") {
      payload[key] = Number(payload[key]);
    }
  }
  if (spec.hasUrgencyAndReason) {
    payload.urgency = payload.urgency || "Normal";
  }
  return payload;
}

export function parseIncreasePayload(entries) {
  return {
    quantity: Number(entries.quantity),
    urgency: entries.urgency,
  };
}
