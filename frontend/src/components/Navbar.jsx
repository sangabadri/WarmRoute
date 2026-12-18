export default function Navbar({ page, sessionId, onRefresh, onLoadFixture }) {
  return (
    <header className="top">
      <div>
        <small>WORKSPACE</small>
        <h2>{page}</h2>
      </div>
      <span className="session">
        ● Session active · {sessionId?.slice(0, 8)}
      </span>
      <button className="light" onClick={() => onLoadFixture("shortage")}>
        Load shortage demo
      </button>
      <button className="light" onClick={() => onLoadFixture("surplus")}>
        Load surplus demo
      </button>
      <button className="light" onClick={onRefresh}>
        ↻ Refresh
      </button>
    </header>
  );
}
