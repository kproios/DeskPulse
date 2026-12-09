import { useEffect, useState } from "react";
import { usePulse } from "../store";
import { Icon } from "../icons";
import { formatRelativeTime } from "../ui";
import {
  disablePush,
  enablePush,
  getInstallPrompt,
  isStandalone,
  promptInstall,
  pushEnabled,
  subscribeInstallListeners,
} from "../pwa";

function StatRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="stat-row">
      <span className="k">{k}</span>
      <span className="v">{v}</span>
    </div>
  );
}

export function SettingsView() {
  const { snapshot, logout } = usePulse();
  const [notifEnabled, setNotifEnabled] = useState<boolean | null>(null);
  const [notifError, setNotifError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [canInstall, setCanInstall] = useState(false);

  useEffect(() => {
    void pushEnabled().then(setNotifEnabled);
    const update = () => setCanInstall(Boolean(getInstallPrompt()));
    update();
    return subscribeInstallListeners(update);
  }, []);

  const toggleNotifications = async () => {
    setBusy(true);
    setNotifError(null);
    try {
      if (notifEnabled) {
        await disablePush();
        setNotifEnabled(false);
      } else {
        const result = await enablePush();
        if (result.ok) setNotifEnabled(true);
        else setNotifError(result.error ?? "Could not enable notifications.");
      }
    } finally {
      setBusy(false);
    }
  };

  const standalone = isStandalone();

  return (
    <div className="view">
      <div>
        <h1 className="view-title">Settings</h1>
      </div>

      <section className="card">
        <div className="section-head">
          <span className="section-title">Notifications</span>
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-label">Push notifications</div>
            <div className="setting-desc">
              Alert me when an agent finishes, hits an error or needs input.
            </div>
          </div>
          <button
            className={`switch ${notifEnabled ? "on" : ""}`}
            onClick={toggleNotifications}
            disabled={busy || notifEnabled === null}
            aria-label="Toggle push notifications"
          />
        </div>
        {notifError ? (
          <div className="tiny" style={{ color: "var(--error)", marginTop: 6 }}>
            {notifError}
          </div>
        ) : (
          <div className="tiny faint" style={{ marginTop: 6 }}>
            On iPhone, install DeskPulse first (below) — push arrives via the installed app.
          </div>
        )}
      </section>

      <section className="card">
        <div className="section-head">
          <span className="section-title">Install</span>
        </div>
        {standalone ? (
          <div className="small dim">DeskPulse is installed and running as an app.</div>
        ) : canInstall ? (
          <button className="btn block" onClick={() => void promptInstall()}>
            <Icon name="download" size={17} /> Install DeskPulse
          </button>
        ) : (
          <div className="small dim">
            To add DeskPulse to your iPhone: tap the <b>Share</b> button, then{" "}
            <b>&ldquo;Add to Home Screen&rdquo;</b>.
          </div>
        )}
      </section>

      <section className="card">
        <div className="section-head">
          <span className="section-title">About</span>
        </div>
        <StatRow k="Hub" v={window.location.host} />
        <StatRow k="Version" v="0.1.0" />
        <StatRow
          k="Last checked"
          v={snapshot?.lastCheckedAt ? formatRelativeTime(snapshot.lastCheckedAt) : "—"}
        />
      </section>

      <button className="btn ghost block" onClick={() => void logout()}>
        <Icon name="logout" size={17} /> Sign out
      </button>
    </div>
  );
}