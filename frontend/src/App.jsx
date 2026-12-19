import { useState } from "react";
import Sidebar from "./components/Sidebar";
import Navbar from "./components/Navbar";
import Dashboard from "./components/Dashboard";
import { useDashboard } from "./hooks/useDashboard";

export default function App() {
  const [page, setPage] = useState("Overview");
  const {
    sessionId,
    data,
    errorInfo,
    pendingKey,
    routeState,
    refresh,
    mutate,
    loadFixture,
    showRoute,
    clearRoute,
  } = useDashboard();

  return (
    <div className="app">
      <Sidebar page={page} onChange={setPage} />
      <div className="main">
        <Navbar
          page={page}
          sessionId={sessionId}
          pendingKey={pendingKey}
          onRefresh={refresh}
          onLoadFixture={loadFixture}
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
              disabled={Boolean(pendingKey)}
              onClick={
                errorInfo.status === 401 ? () => loadFixture("empty") : refresh
              }
            >
              {errorInfo.status === 401 ? "Start new session" : "Refresh"}
            </button>
          </div>
        )}

        {data ? (
          <Dashboard
            page={page}
            data={data}
            mutate={mutate}
            pendingKey={pendingKey}
            routeState={routeState}
            onShowRoute={showRoute}
            onClearRoute={clearRoute}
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
                <button
                  type="button"
                  disabled={Boolean(pendingKey)}
                  onClick={() => loadFixture("shortage")}
                >
                  Load shortage demo
                </button>
                <button
                  type="button"
                  className="light"
                  disabled={Boolean(pendingKey)}
                  onClick={() => loadFixture("surplus")}
                >
                  Load surplus demo
                </button>
                <button
                  type="button"
                  className="light"
                  disabled={Boolean(pendingKey)}
                  onClick={() => loadFixture("empty")}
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
