import type { MachineInfo, SessionSummary } from "@deskpulse/protocol";
import {
  ConfidenceBadge,
  ProviderChip,
  StatusPill,
  formatRelativeTime,
  formatTokens,
} from "../ui";
import { Icon } from "../icons";

export function SessionCard({
  session,
  machine,
  onOpen,
}: {
  session: SessionSummary;
  machine?: MachineInfo;
  onOpen: (session: SessionSummary) => void;
}) {
  const needsAttention = session.state === "error" || session.state === "waiting";
  const title = session.title || session.projectName || "Untitled session";
  const showTask = session.currentTask && session.currentTask !== session.title;

  return (
    <button
      className={`session-card ${needsAttention ? "needs-attention" : ""}`}
      onClick={() => onOpen(session)}
    >
      <div className="session-top">
        <ProviderChip provider={session.provider} />
        <span className="session-title">{title}</span>
        <StatusPill state={session.state} />
      </div>

      {showTask ? <div className="session-task">{session.currentTask}</div> : null}

      <div className="session-meta">
        {machine ? (
          <span className="m">
            <Icon name="monitor" size={13} /> {machine.name}
          </span>
        ) : null}
        {session.projectName ? (
          <span className="m">
            <Icon name="folder" size={13} /> {session.projectName}
          </span>
        ) : null}
        {session.lastActivityAt ? (
          <span className="m">
            <Icon name="clock" size={13} /> {formatRelativeTime(session.lastActivityAt)}
          </span>
        ) : null}
        {session.model ? <span className="m mono">{session.model}</span> : null}
      </div>

      {session.usage && (session.usage.totalTokens ?? 0) > 0 ? (
        <div className="usage-chips">
          <span className="usage-chip">{formatTokens(session.usage.totalTokens)} tokens</span>
          {session.usage.requestCount ? (
            <span className="usage-chip">{session.usage.requestCount} requests</span>
          ) : null}
          <ConfidenceBadge confidence={session.usage.confidence} />
        </div>
      ) : null}
    </button>
  );
}