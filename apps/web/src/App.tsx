import { useState } from "react";
import { usePulse } from "./store";
import type { View } from "./nav";
import { Login } from "./components/Login";
import { Header } from "./components/Header";
import { BottomNav } from "./components/BottomNav";
import { Dashboard } from "./components/Dashboard";
import { SessionsView } from "./components/SessionsView";
import { TimelineView } from "./components/TimelineView";
import { UsageView } from "./components/UsageView";
import { MachinesView } from "./components/MachinesView";
import { SettingsView } from "./components/SettingsView";
import { SessionDetailSheet } from "./components/SessionDetail";
import { NotificationsSheet } from "./components/NotificationsSheet";
import { Icon } from "./icons";

export function App() {
  const { status, error, refresh } = usePulse();
  const [view, setView] = useState<View>("home");
  const [showSettings, setShowSettings] = useState(false);
  const [openSessionId, setOpenSessionId] = useState<string | null>(null);
  const [showNotifications, setShowNotifications] = useState(false);

  if (status === "initializing") {
    return (
      <div className="center-screen">
        <div className="spinner" />
        <div className="dim">Connecting to DeskPulse…</div>
      </div>
    );
  }

  if (status === "unauthenticated") {
    return <Login />;
  }

  if (status === "error") {
    return (
      <div className="center-screen">
        <Icon name="wifiOff" size={40} />
        <div className="dim">{error ?? "Cannot reach the DeskPulse hub."}</div>
        <button className="btn" onClick={() => void refresh()}>
          <Icon name="refresh" size={16} /> Retry
        </button>
      </div>
    );
  }

  const currentView: View = showSettings ? "settings" : view;
  const navigate = (next: View) => {
    setView(next);
    setShowSettings(false);
  };

  return (
    <div className="app">
      <Header
        onOpenNotifications={() => setShowNotifications(true)}
        onOpenSettings={() => setShowSettings(true)}
      />
      <main className="content">
        {currentView === "home" ? (
          <Dashboard onOpenSession={(s) => setOpenSessionId(s.id)} onNavigate={navigate} />
        ) : null}
        {currentView === "sessions" ? (
          <SessionsView onOpenSession={(id) => setOpenSessionId(id)} />
        ) : null}
        {currentView === "timeline" ? (
          <TimelineView onOpenSession={(id) => setOpenSessionId(id)} />
        ) : null}
        {currentView === "usage" ? <UsageView /> : null}
        {currentView === "machines" ? <MachinesView /> : null}
        {currentView === "settings" ? <SettingsView /> : null}
      </main>
      <BottomNav view={currentView} onNavigate={navigate} />

      {openSessionId ? (
        <SessionDetailSheet sessionId={openSessionId} onClose={() => setOpenSessionId(null)} />
      ) : null}
      {showNotifications ? (
        <NotificationsSheet onClose={() => setShowNotifications(false)} />
      ) : null}
    </div>
  );
}