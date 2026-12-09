import { useState, type FormEvent } from "react";
import { usePulse } from "../store";
import { Icon } from "../icons";

export function Login() {
  const { login } = usePulse();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      await login(password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <form className="card login-card" onSubmit={submit}>
        <div className="login-logo">
          <Icon name="pulse" size={38} />
        </div>
        <div className="login-title">DeskPulse</div>
        <div className="login-sub">Your AI agents, at a glance.</div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your DeskPulse password"
            autoFocus
            autoComplete="current-password"
          />
        </div>
        {error ? <div className="error-text">{error}</div> : null}
        <button className="btn primary block" type="submit" disabled={busy || !password}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
        <div className="tiny faint" style={{ textAlign: "center" }}>
          Set the password with <span className="mono">DESKPULSE_PASSWORD</span> on the hub.
        </div>
      </form>
    </div>
  );
}