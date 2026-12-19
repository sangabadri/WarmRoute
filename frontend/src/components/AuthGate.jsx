import { useState } from "react";

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "http://localhost:3000")
  .replace(/\/api\/?$/, "")
  .replace(/\/$/, "");
const ROLE_OPTIONS = [
  ["supplier", "Blanket supplier"],
  ["requester", "Blanket requester"],
  ["volunteer", "Volunteer"],
];

export default function AuthGate({ children }) {
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("warmroute-user") || "null");
    } catch {
      return null;
    }
  });
  const [mode, setMode] = useState("signin");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(form.entries());
    try {
      const response = await fetch(`${API_BASE}/api/auth/${mode}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to sign in");
      localStorage.removeItem("warmroute-session");
      localStorage.setItem("warmroute-token", result.token);
      localStorage.setItem("warmroute-user", JSON.stringify(result.user));
      setUser(result.user);
    } catch (requestError) {
      setError(requestError.message || "Unable to connect to WarmRoute");
    } finally {
      setBusy(false);
    }
  }

  function signOut() {
    localStorage.removeItem("warmroute-token");
    localStorage.removeItem("warmroute-user");
    localStorage.removeItem("warmroute-session");
    setUser(null);
  }

  if (user && localStorage.getItem("warmroute-token")) {
    return children({ user, signOut });
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand"><span aria-hidden="true">❄</span> WarmRoute</div>
        <p className="eyebrow">WINTER RELIEF NETWORK</p>
        <h1>{mode === "signin" ? "Welcome back" : "Create your account"}</h1>
        <p className="auth-intro">
          Sign in to coordinate blanket supplies, requests, and deliveries.
        </p>
        <form onSubmit={submit} className="auth-form">
          {mode === "signup" && (
            <label className="field">Full name<input name="name" autoComplete="name" required minLength={2} maxLength={100} /></label>
          )}
          <label className="field">Email address<input name="email" type="email" autoComplete="email" required /></label>
          <label className="field">Password<input name="password" type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} required minLength={10} /></label>
          {mode === "signup" && (
            <label className="field">I am a<select name="role" defaultValue="requester">{ROLE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          )}
          {error && <div className="alert" role="alert">{error}</div>}
          <button type="submit" disabled={busy}>{busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}</button>
        </form>
        <p className="auth-switch">
          {mode === "signin" ? "New to WarmRoute?" : "Already have an account?"}{" "}
          <button type="button" className="auth-link" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setError(""); }}>
            {mode === "signin" ? "Create an account" : "Sign in"}
          </button>
        </p>
      </section>
    </main>
  );
}
