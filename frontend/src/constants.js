export const PAGES = [
  { id: "overview", label: "Overview", icon: "⌂" },
  { id: "supply", label: "Supply Provider", icon: "▤" },
  { id: "request", label: "Requester", icon: "⌖" },
  { id: "volunteer", label: "Volunteer", icon: "♧" },
  { id: "inventory", label: "Inventory", icon: "▦" },
  { id: "deliveries", label: "Deliveries", icon: "⇄" },
];

export const PAGE_ROLES = {
  overview: ["admin", "supplier", "requester", "volunteer"],
  supply: ["admin", "supplier"],
  request: ["admin", "requester"],
  volunteer: ["admin", "volunteer"],
  inventory: ["admin"],
  deliveries: ["admin", "volunteer"],
};

export const PAGE_BY_ID = Object.fromEntries(PAGES.map((page) => [page.id, page]));

export const FIXTURE_ACTIONS = [
  { id: "shortage", label: "Load shortage demo" },
  { id: "surplus", label: "Load surplus demo" },
];
