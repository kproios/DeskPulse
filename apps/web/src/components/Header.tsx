import { usePulse } from "../store";
import { Icon } from "../icons";

export function Header({
  onOpenNotifications,
  onOpenSettings,
}: {
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
}) {
  const { snapshot } = usePulse();
  const online = Boolean(snapshot);
  const unread = snapshot?.unreadCount ?? 0;

  return (
    <header className="header">
      <div className="brand">
        <span className="brand-logo">
          <Icon name="pulse" size={17} />
        </span>
        DeskPulse
      </div>
      <div className="header-spacer" />
      <span className="conn-pill" title={online ? "Connected to the hub" : "Disconnected"}>
        <span className={`conn-dot ${online ? "online" : "offline"}`} />
        {online ? "Live" : "Offline"}
      </span>
      <button className="icon-btn" onClick={onOpenSettings} aria-label="Settings">
        <Icon name="settings" />
      </button>
      <button className="icon-btn" onClick={onOpenNotifications} aria-label="Notifications">
        <Icon name="bell" />
        {unread > 0 ? <span className="badge-dot">{unread > 9 ? "9+" : unread}</span> : null}
      </button>
    </header>
  );
}