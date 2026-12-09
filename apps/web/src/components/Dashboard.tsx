import type { SessionSummary } from "@deskpulse/protocol";
import { usePulse } from "../store";
import type { View } from "../nav";
import { SessionCard } from "./SessionCard";
import {
  ConfidenceBadge,
  EmptyState,
  Meter,
  formatRelativeTime,
  formatTokens,
} from "../ui";
import { Icon } from "../icons";

function StatusTile({
  count,
  label,
  tone,
}: {
  count: number;
  label: string;
  tone?: string;
}) {
  return (
    <div className={`status-tile ${tone ?? ""}`}>
      <span className="count">{count}</span>
      <span className="label">{label}</span>
    </div>
  );
}

export function Dashboard({
  onOpenSession,
  onNavigate,
}: {
  onOpenSession: (session: SessionSummary) => void;
  onNavigate: (view: View) => void;
}) {
  const { snapshot, markChecked } = usePulse();
  if (!snapshot) return null;

  const { sessions, statusCounts, usage, machines, lastCheckedAt } = snapshot;
  const machineById = new Map(machines.map((m) => [m.id, m]));

  const attention = sessions.filter((s) => s.state === "error" || s.state === "waiting");
  const active = sessions.filter((s) => s.state === "working");
  const onlineMachines = machines.filter((m) => m.online).length;

  const newEvents = lastCheckedAt
    ? snapshot.recentEvents.filter((e) => e.ts > lastCheckedAt)
    : [];
  const hasNew = newEvents.length > 0 || snapshot.unreadCount > 0;

  const totalTokens = usage.totals.totalTokens;
  const totalConfidence = usage.totals.confidence;

  return (
    <div className="view">
      <div>
        <h1 className="view-title">Home</h1>
        <p className="view-subtitle">
          {onlineMachines} of {machines.length} machines online · {active.length} working now
        </p>
      </div>

      {hasNew ? (
        <button
          className="attention-item"
          style={{ borderColor: "rgba(45,212,191,0.4)" }}
          onClick={() => {
            markChecked();
            onNavigate("timeline");
          }}
        >
          <span className="a-icon" style={{ background: "rgba(45,212,191,0.15)", color: "var(--accent)" }}>
            <Icon name="zap" size={18} />
          </span>
          <span className="a-body">
            <span className="a-title">
              {newEvents.length > 0
                ? `${newEvents.length} new event${newEvents.length === 1 ? "" : "s"}`
                : `${snapshot.unreadCount} unread notification${snapshot.unreadCount === 1 ? "" : "s"}`}
            </span>
            <span className="a-sub">
              {lastCheckedAt ? `Since ${formatRelativeTime(lastCheckedAt)}` : "Since you last checked"}
            </span>
          </span>
          <Icon name="back" size={18} />
        </button>
      ) : null}

      <div className="status-grid">
        <StatusTile count={statusCounts.working ?? 0} label="Working" tone="working" />
        <StatusTile count={statusCounts.waiting ?? 0} label="Waiting on you" tone="waiting" />
        <StatusTile count={statusCounts.error ?? 0} label="Errors" tone="error" />
        <StatusTile count={statusCounts.completed ?? 0} label="Completed" tone="completed" />
        <StatusTile count={statusCounts.idle ?? 0} label="Idle" tone="idle" />
        <StatusTile count={sessions.length} label="Total sessions" tone="total" />
      </div>

      {attention.length > 0 ? (
        <section className="card">
          <div className="section-head">
            <span className="section-title">Needs your attention</span>
            <button className="section-link" onClick={() => onNavigate("sessions")}>
              View all
            </button>
          </div>
          <div className="list">
            {attention.slice(0, 4).map((s) => (
              <SessionCard
                key={s.id}
                session={s}
                machine={machineById.get(s.machineId)}
                onOpen={onOpenSession}
              />
            ))}
          </div>
        </section>
      ) : null}

      {active.length > 0 ? (
        <section className="card">
          <div className="section-head">
            <span className="section-title">Working now</span>
            <button className="section-link" onClick={() => onNavigate("sessions")}>
              View all
            </button>
          </div>
          <div className="list">
            {active.slice(0, 4).map((s) => (
              <SessionCard
                key={s.id}
                session={s}
                machine={machineById.get(s.machineId)}
                onOpen={onOpenSession}
              />
            ))}
          </div>
        </section>
      ) : null}

      {sessions.length === 0 && machines.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="pulse"
            title="No agents connected yet"
            sub="Start a DeskPulse agent on one of your machines to see its sessions here."
          />
        </div>
      ) : null}

      <section className="card">
        <div className="section-head">
          <span className="section-title">Tracked usage</span>
          <button className="section-link" onClick={() => onNavigate("usage")}>
            Details
          </button>
        </div>
        <div className="big-stat">
          <span className="value">{formatTokens(totalTokens)}</span>
          <span className="label" style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
            total tokens across {sessions.length} sessions <ConfidenceBadge confidence={totalConfidence} />
          </span>
        </div>
        {usage.allowances.length > 0 ? (
          <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 12 }}>
            {usage.allowances.slice(0, 2).map((a, i) => (
              <div key={i}>
                <div className="stat-row" style={{ border: "none", padding: "0 0 5px" }}>
                  <span className="k">{a.label}</span>
                  <span className="v">
                    {a.remainingPercent !== undefined ? `${Math.round(a.remainingPercent)}% left` : "—"}
                  </span>
                </div>
                {a.usedPercent !== undefined ? <Meter percent={a.usedPercent} /> : null}
              </div>
            ))}
          </div>
        ) : (
          <div className="tiny faint" style={{ marginTop: 10 }}>
            No allowance data reported. Token counts above are measured from session transcripts.
          </div>
        )}
      </section>
    </div>
  );
}