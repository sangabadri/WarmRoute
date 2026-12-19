import { useState } from "react";
import Sidebar from "./components/Sidebar";
import Navbar from "./components/Navbar";
import Dashboard from "./components/Dashboard";
import { FIXTURE_ACTIONS, PAGE_BY_ID } from "./constants";
import { PAGE_ROLES } from "./constants";
import { useDashboard } from "./hooks/useDashboard";

export default function App({ user, signOut }) {
  const [pageId, setPageId] = useState("overview");
  const { sessionId, data, errorInfo, busy, routeState, actions } = useDashboard();

  const handlePageChange = (nextPageId) => {
    if (!PAGE_ROLES[nextPageId]?.includes(user.role)) return;
    setPageId(nextPageId);
    actions.clearRoute();
  };

  return (
    <div className="app">
      <Sidebar pageId={pageId} onChange={handlePageChange} role={user.role} />
      <div className="main">
        <Navbar
          pageLabel={PAGE_BY_ID[pageId]?.label || "Overview"}
          sessionId={sessionId}
          sessionBusy={busy.session}
          onRefresh={actions.refresh}
          onLoadFixture={actions.loadFixture}
          user={user}
          onSignOut={signOut}
        />

        {errorInfo && (
          <div
            className={data ? "alert alert-floating" : "alert"}
            role="alert"
          >
            <span>{errorInfo.message}</span>
            <button
              type="button"
              className="light"
              disabled={busy.session}
              onClick={
                errorInfo.status === 401
                  ? () => actions.loadFixture("empty")
                  : actions.refresh
              }
            >
              {errorInfo.status === 401 ? "Start new session" : "Refresh"}
            </button>
          </div>
        )}

        {data ? (
          <Dashboard
            pageId={pageId}
            role={user.role}
            data={data}
            busy={busy}
            routeState={routeState}
            actions={actions}
          />
        ) : errorInfo ? (
          <main className="content">
            <section className="card">
              <h2>Start a demo session</h2>
              <p>
                Load a synthetic shortage or surplus scenario, or start a blank
                session.
              </p>
              <div className="actions">
                {user.role === "admin" && FIXTURE_ACTIONS.map((fixture, index) => (
                  <button
                    key={fixture.id}
                    type="button"
                    className={index === 0 ? undefined : "light"}
                    disabled={busy.session}
                    onClick={() => actions.loadFixture(fixture.id)}
                  >
                    {fixture.label}
                  </button>
                ))}
                <button
                  type="button"
                  className="light"
                  disabled={busy.session}
                  onClick={() => actions.loadFixture("empty")}
                >
                  New blank session
                </button>
              </div>
            </section>
          </main>
        ) : (
          <div className="loading">
            Connecting to the coordination network…
          </div>
        )}
      </div>
    </div>
  );
}
