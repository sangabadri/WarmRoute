import { useState } from "react";
import Sidebar from "./components/Sidebar";
import Navbar from "./components/Navbar";
import Dashboard from "./components/Dashboard";
import { useDashboard } from "./hooks/useDashboard";
export default function App() {
  const [page, setPage] = useState("Overview");
  const { sessionId, data, error, refresh, mutate, loadFixture } =
    useDashboard();
  return (
    <div className="app">
      <Sidebar page={page} onChange={setPage} />
      <div className="main">
        <Navbar
          page={page}
          sessionId={sessionId}
          onRefresh={refresh}
          onLoadFixture={loadFixture}
        />
        {data ? (
          <Dashboard page={page} data={data} mutate={mutate} error={error} />
        ) : (
          <div className="loading">
            {error || "Connecting to the coordination network…"}
          </div>
        )}
      </div>
    </div>
  );
}
