import { PAGE_ROLES, PAGES } from "../constants";

export default function Sidebar({ pageId, onChange, role }) {
  const pages = PAGES.filter((page) => PAGE_ROLES[page.id].includes(role));
  return (
    <aside className="sidebar">
      <div className="brand">
        <span aria-hidden="true">❄</span>
        <div>
          WarmRoute<small>WINTER RELIEF NETWORK</small>
        </div>
      </div>
      <small className="navlabel">WORKSPACES</small>
      {pages.map(({ id, label, icon }) => (
        <button
          type="button"
          className={pageId === id ? "nav active" : "nav"}
          key={id}
          aria-current={pageId === id ? "page" : undefined}
          onClick={() => onChange(id)}
        >
          <span aria-hidden="true">{icon}</span>
          {label}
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
