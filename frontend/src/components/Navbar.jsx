import { FIXTURE_ACTIONS } from "../constants";

export default function Navbar({
  pageLabel,
  sessionId,
  sessionBusy,
  onRefresh,
  onLoadFixture,
  user,
  onSignOut,
}) {
  return (
    <header className="top">
      <div>
        <small>WORKSPACE</small>
        <h2>{pageLabel}</h2>
      </div>
      <span className="session">
        {sessionId
          ? `● Session active · ${sessionId.slice(0, 8)}`
          : "○ No active session"}
      </span>
      <span className="user-badge">{user.name} · {user.role}</span>
      {user.role === "admin" && FIXTURE_ACTIONS.map((fixture) => (
        <button
          key={fixture.id}
          type="button"
          className="light"
          disabled={sessionBusy}
          onClick={() => onLoadFixture(fixture.id)}
        >
          {fixture.label}
        </button>
      ))}
      <button
        type="button"
        className="light"
        disabled={sessionBusy}
        onClick={onRefresh}
      >
        ↻ Refresh
      </button>
      <button type="button" className="light" onClick={onSignOut}>Sign out</button>
    </header>
  );
}
