import { useMemo } from "react";
import type { AgentEvent, EventType } from "@deskpulse/protocol";
import { usePulse } from "../store";
import { EmptyState, formatClock, formatRelativeTime } from "../ui";
import { Icon, type IconName } from "../icons";

interface EventMeta {
  icon: IconName;
  color: string;
}

const EVENT_META: Partial<Record<EventType, EventMeta>> = {
  session_started: { icon: "play", color: "var(--accent)" },
  session_resumed: { icon: "refresh", color: "var(--accent)" },
  session_ended: { icon: "checkCircle", color: "var(--completed)" },
  user_message: { icon: "user", color: "var(--completed)" },
  assistant_message: { icon: "terminal", color: "var(--accent)" },
  tool_use: { icon: "tool", color: "var(--waiting)" },
  tool_result: { icon: "check", color: "var(--text-dim)" },
  approval_requested: { icon: "clock", color: "var(--waiting)" },
  approval_resolved: { icon: "checkCircle", color: "var(--accent)" },
  question_asked: { icon: "message", color: "var(--waiting)" },
  question_answered: { icon: "check", color: "var(--accent)" },
  usage_update: { icon: "chart", color: "var(--text-dim)" },
  limit_reached: { icon: "alert", color: "var(--error)" },
  error: { icon: "alert", color: "var(--error)" },
  command_sent: { icon: "send", color: "var(--accent)" },
  command_result: { icon: "checkCircle", color: "var(--completed)" },
  note: { icon: "info", color: "var(--text-dim)" },
};

function eventMeta(type: EventType): EventMeta {
  return EVENT_META[type] ?? { icon: "info", color: "var(--text-dim)" };
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

export function TimelineView({
  onOpenSession,
}: {
  onOpenSession: (sessionId: string) => void;
}) {
  const { snapshot } = usePulse();

  const groups = useMemo(() => {
    const events = snapshot?.recentEvents ?? [];
    const map = new Map<string, AgentEvent[]>();
    for (const e of events) {
      const key = e.ts.slice(0, 10);
      const list = map.get(key) ?? [];
      list.push(e);
      map.set(key, list);
    }
    return [...map.entries()];
  }, [snapshot?.recentEvents]);

  const sessionTitle = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of snapshot?.sessions ?? []) {
      map.set(s.id, s.title || s.projectName || "session");
    }
    return map;
  }, [snapshot?.sessions]);

  if (!snapshot) return null;

  return (
    <div className="view">
      <div>
        <h1 className="view-title">Activity</h1>
        <p className="view-subtitle">Unified timeline across all agents</p>
      </div>

      {groups.length === 0 ? (
        <div className="card">
          <EmptyState icon="activity" title="No activity yet" sub="Events will appear here as agents work." />
        </div>
      ) : (
        <div className="card">
          <div className="timeline">
            {groups.map(([day, events]) => (
              <div key={day}>
                <div className="tl-day">{dayLabel(events[0].ts)}</div>
                {events.map((e, idx) => {
                  const meta = eventMeta(e.type);
                  const title =
                    e.title ||
                    e.message ||
                    e.type.replace(/_/g, " ");
                  return (
                    <div className="tl-item" key={e.id}>
                      <div className="tl-rail">
                        <span
                          className="tl-icon"
                          style={{ color: meta.color, borderColor: `${meta.color}44` }}
                        >
                          <Icon name={meta.icon} size={15} />
                        </span>
                        {idx < events.length - 1 ? <span className="tl-line" /> : null}
                      </div>
                      <div className="tl-body">
                        <div className="tl-head">
                          <span className="tl-title truncate">{title}</span>
                          <span className="tl-time" title={formatRelativeTime(e.ts)}>
                            {formatClock(e.ts)}
                          </span>
                        </div>
                        {e.message && e.message !== title ? (
                          <div className="tl-msg">{e.message}</div>
                        ) : null}
                        {e.sessionId && sessionTitle.has(e.sessionId) ? (
                          <button
                            className="tl-session"
                            onClick={() => onOpenSession(e.sessionId as string)}
                          >
                            {sessionTitle.get(e.sessionId)}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}