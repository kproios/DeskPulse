import { useEffect } from "react";
import type { NotificationType } from "@deskpulse/protocol";
import { usePulse } from "../store";
import { Icon, type IconName } from "../icons";
import { formatRelativeTime } from "../ui";

const NOTIF_META: Record<NotificationType, { icon: IconName; color: string }> = {
  agent_finished: { icon: "checkCircle", color: "var(--completed)" },
  agent_error: { icon: "alert", color: "var(--error)" },
  usage_limit: { icon: "chart", color: "var(--waiting)" },
  needs_input: { icon: "message", color: "var(--waiting)" },
  agent_offline: { icon: "wifiOff", color: "var(--text-dim)" },
  agent_online: { icon: "pulse", color: "var(--accent)" },
  command_result: { icon: "check", color: "var(--accent)" },
};

export function NotificationsSheet({ onClose }: { onClose: () => void }) {
  const { snapshot, markChecked } = usePulse();

  useEffect(() => {
    markChecked();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const notifications = snapshot?.notifications ?? [];

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" />
        <div className="sheet-head">
          <div className="sheet-title">Notifications</div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>

        {notifications.length === 0 ? (
          <div className="empty">No notifications yet.</div>
        ) : (
          <div className="list">
            {notifications.map((n) => {
              const meta = NOTIF_META[n.type] ?? { icon: "info" as IconName, color: "var(--text-dim)" };
              return (
                <div className={`notif-item ${n.read ? "" : "unread"}`} key={n.id}>
                  <span className="notif-icon" style={{ color: meta.color }}>
                    <Icon name={meta.icon} />
                  </span>
                  <div className="notif-body">
                    <div className="notif-title">{n.title}</div>
                    {n.body ? <div className="notif-text">{n.body}</div> : null}
                  </div>
                  <span className="notif-time">{formatRelativeTime(n.ts)}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}