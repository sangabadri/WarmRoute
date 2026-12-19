export default function Navbar({
  page,
  sessionId,
  pendingKey,
  onRefresh,
  onLoadFixture,
}) {
  const busy = Boolean(pendingKey);

  return (
    <header className="top">
      <div>
        <small>WORKSPACE</small>
        <h2>{page}</h2>
      </div>
      <span className="session">
        {sessionId ? `● Session active · ${sessionId.slice(0, 8)}` : "○ No active session"}
      </span>
      <button
        type="button"
        className="light"
        disabled={busy}
        onClick={() => onLoadFixture("shortage")}
      >
        Load shortage demo
      </button>
      <button
        type="button"
        className="light"
        disabled={busy}
        onClick={() => onLoadFixture("surplus")}
      >
        Load surplus demo
      </button>
      <button
        type="button"
        className="light"
        disabled={busy}
        onClick={onRefresh}
      >
        ↻ Refresh
      </button>
    </header>
  );
}
