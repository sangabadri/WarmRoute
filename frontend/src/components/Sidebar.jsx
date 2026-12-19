const pages = [
  "Overview",
  "Supply Provider",
  "Requester",
  "Volunteer",
  "Inventory",
  "Deliveries",
];

export default function Sidebar({ page, onChange }) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <span aria-hidden="true">❄</span>
        <div>
          WarmRoute<small>WINTER RELIEF NETWORK</small>
        </div>
      </div>
      <small className="navlabel">WORKSPACES</small>
      {pages.map((p, i) => (
        <button
          type="button"
          className={page === p ? "nav active" : "nav"}
          key={p}
          aria-current={page === p ? "page" : undefined}
          onClick={() => onChange(p)}
        >
          <span aria-hidden="true">{["⌂", "▤", "⌖", "♧", "▦", "⇄"][i]}</span>
          {p}
        </button>
      ))}
      <div className="sidefoot">
        Greedy, explainable allocation
        <br />
        OpenStreetMap schematic routes
      </div>
    </aside>
  );
}
