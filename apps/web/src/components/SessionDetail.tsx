import { useEffect, useState } from "react";
import type { CommandType } from "@deskpulse/protocol";
import { api, type SessionDetail } from "../api";
import { usePulse } from "../store";
import { Icon } from "../icons";
import {
  ConfidenceBadge,
  ProviderChip,
  StatusPill,
  formatDateTime,
  formatMoney,
  formatRelativeTime,
  formatTokens,
} from "../ui";

function DetailCell({ k, v }: { k: string; v: string }) {
  return (
    <div className="detail-cell">
      <div className="k">{k}</div>
      <div className="v">{v}</div>
    </div>
  );
}

export function SessionDetailSheet({
  sessionId,
  onClose,
}: {
  sessionId: string;
  onClose: () => void;
}) {
  const { sendCommand, markSeen } = usePulse();
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showInstruction, setShowInstruction] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = () => {
    api
      .session(sessionId)
      .then((d) => setDetail(d))
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load session"));
  };

  useEffect(() => {
    markSeen(sessionId);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  const run = async (type: CommandType, payload?: Record<string, unknown>) => {
    setSending(true);
    setFeedback(null);
    try {
      await sendCommand(sessionId, type, payload);
      setFeedback(
        type === "instruction"
          ? "Instruction queued for the agent."
          : `${type.charAt(0).toUpperCase()}${type.slice(1)} queued for the agent.`,
      );
      setShowInstruction(false);
      setInstruction("");
      load();
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : "Command failed");
    } finally {
      setSending(false);
    }
  };

  const s = detail?.session;

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" />

        {!s && !error ? (
          <div className="center-screen" style={{ minHeight: 200 }}>
            <div className="spinner" />
          </div>
        ) : error ? (
          <div className="empty">{error}</div>
        ) : s ? (
          <>
            <div className="sheet-head">
              <ProviderChip provider={s.provider} />
              <div className="sheet-title">{s.title || s.projectName || "Session"}</div>
              <button className="icon-btn" onClick={onClose} aria-label="Close">
                <Icon name="x" />
              </button>
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <StatusPill state={s.state} />
              <ConfidenceBadge confidence={s.stateConfidence} />
              {s.attention && s.attention.length > 0 ? (
                <span className="tag" style={{ color: "var(--waiting)" }}>
                  <Icon name="alert" size={12} /> needs attention
                </span>
              ) : null}
            </div>

            {s.currentTask ? (
              <p className="small dim" style={{ marginTop: 12 }}>
                {s.currentTask}
              </p>
            ) : null}

            <div className="detail-grid">
              <DetailCell k="Provider" v={s.provider} />
              <DetailCell
                k="Last activity"
                v={s.lastActivityAt ? formatRelativeTime(s.lastActivityAt) : "—"}
              />
              <DetailCell k="Model" v={s.model ?? "—"} />
              <DetailCell k="Branch" v={s.gitBranch ?? "—"} />
              <DetailCell k="Started" v={s.startedAt ? formatDateTime(s.startedAt) : "—"} />
              <DetailCell k="Turns" v={s.turnCount !== undefined ? String(s.turnCount) : "—"} />
            </div>

            {s.usage && (s.usage.totalTokens ?? 0) > 0 ? (
              <div className="card flat" style={{ marginBottom: 12 }}>
                <div className="section-head">
                  <span className="section-title">Usage</span>
                  <ConfidenceBadge confidence={s.usage.confidence} />
                </div>
                <div className="stat-row">
                  <span className="k">Total tokens</span>
                  <span className="v">{formatTokens(s.usage.totalTokens)}</span>
                </div>
                {s.usage.requestCount ? (
                  <div className="stat-row">
                    <span className="k">Requests</span>
                    <span className="v">{s.usage.requestCount}</span>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="section-head">
              <span className="section-title">Remote control</span>
            </div>
            {feedback ? (
              <div className="tiny" style={{ color: "var(--accent)", marginBottom: 8 }}>
                {feedback}
              </div>
            ) : null}

            {showInstruction ? (
              <div className="field" style={{ marginBottom: 10 }}>
                <textarea
                  className="input"
                  placeholder="Type an instruction for this agent…"
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                  autoFocus
                />
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    className="btn primary small"
                    disabled={sending || !instruction.trim()}
                    onClick={() => run("instruction", { instruction })}
                  >
                    <Icon name="send" size={14} /> Send
                  </button>
                  <button className="btn ghost small" onClick={() => setShowInstruction(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
                <button
                  className="btn small"
                  disabled={sending}
                  onClick={() => setShowInstruction(true)}
                >
                  <Icon name="send" size={14} /> Instruction
                </button>
                <button className="btn small" disabled={sending} onClick={() => run("resume")}>
                  <Icon name="play" size={14} /> Resume
                </button>
                {s.state === "waiting" ? (
                  <button
                    className="btn small primary"
                    disabled={sending}
                    onClick={() => run("approve")}
                  >
                    <Icon name="check" size={14} /> Approve
                  </button>
                ) : null}
                <button
                  className="btn small danger"
                  disabled={sending}
                  onClick={() => run("interrupt")}
                >
                  <Icon name="pause" size={14} /> Interrupt
                </button>
              </div>
            )}

            <div className="section-head">
              <span className="section-title">Recent activity</span>
            </div>
            {detail && detail.events.length > 0 ? (
              <div className="list" style={{ maxHeight: 260, overflowY: "auto" }}>
                {detail.events.slice(0, 40).map((e) => (
                  <div className="tl-item" key={e.id}>
                    <div className="tl-rail">
                      <span className="tl-icon">
                        <Icon name="activity" size={13} />
                      </span>
                    </div>
                    <div className="tl-body" style={{ paddingBottom: 10 }}>
                      <div className="tl-head">
                        <span className="tl-title truncate">
                          {e.title || e.message || e.type.replace(/_/g, " ")}
                        </span>
                        <span className="tl-time">{formatRelativeTime(e.ts)}</span>
                      </div>
                      {e.message && e.message !== e.title ? (
                        <div className="tl-msg">{e.message}</div>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="tiny faint">No recorded activity for this session.</div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}