/**
 * DeskPulse protocol constants.
 *
 * These are the shared vocabulary used by the hub, the agent daemons and the
 * web app. Keeping them in one dependency-free module means every component
 * agrees on provider names, session states, event types and confidence levels.
 */

/** Agent backends DeskPulse knows how to discover and monitor. */
export const PROVIDERS = ["claude-code", "codex", "ollama", "generic"] as const;
export type Provider = (typeof PROVIDERS)[number];

export const PROVIDER_LABELS: Record<Provider, string> = {
  "claude-code": "Claude Code",
  codex: "Codex",
  ollama: "Ollama",
  generic: "Generic",
};

/**
 * Lifecycle states for a discovered session.
 *
 * - working:    the agent is actively producing output right now.
 * - idle:       the session exists but nothing is happening.
 * - waiting:    the agent is blocked on the user (question or approval).
 * - error:      the last observed step failed.
 * - completed:  the agent finished its task and went quiet.
 * - unknown:    DeskPulse could not determine the state.
 */
export const SESSION_STATES = [
  "working",
  "idle",
  "waiting",
  "error",
  "completed",
  "unknown",
] as const;
export type SessionState = (typeof SESSION_STATES)[number];

export const SESSION_STATE_LABELS: Record<SessionState, string> = {
  working: "Working",
  idle: "Idle",
  waiting: "Waiting on you",
  error: "Error",
  completed: "Completed",
  unknown: "Unknown",
};

/**
 * How much DeskPulse trusts a number.
 *
 * - measured:    read directly from a transcript, API or log.
 * - estimated:   derived from measured data via a stated assumption.
 * - unavailable: no data source; shown as such rather than guessed.
 */
export const CONFIDENCE = ["measured", "estimated", "unavailable"] as const;
export type Confidence = (typeof CONFIDENCE)[number];

export const CONFIDENCE_LABELS: Record<Confidence, string> = {
  measured: "Measured",
  estimated: "Estimated",
  unavailable: "Unavailable",
};

/** Kinds of activity DeskPulse records on the unified timeline. */
export const EVENT_TYPES = [
  "session_started",
  "session_ended",
  "session_resumed",
  "user_message",
  "assistant_message",
  "tool_use",
  "tool_result",
  "approval_requested",
  "approval_resolved",
  "question_asked",
  "question_answered",
  "usage_update",
  "limit_reached",
  "error",
  "command_sent",
  "command_result",
  "note",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** Reasons an agent or session may need the user's attention. */
export const ATTENTION_REASONS = [
  "error",
  "waiting_input",
  "waiting_approval",
  "limit_reached",
  "stalled",
  "offline",
] as const;
export type AttentionReason = (typeof ATTENTION_REASONS)[number];

export const ATTENTION_LABELS: Record<AttentionReason, string> = {
  error: "Error",
  waiting_input: "Waiting for input",
  waiting_approval: "Waiting for approval",
  limit_reached: "Usage limit reached",
  stalled: "Stalled",
  offline: "Machine offline",
};

/** Notifications DeskPulse can raise. */
export const NOTIFICATION_TYPES = [
  "agent_finished",
  "agent_error",
  "usage_limit",
  "needs_input",
  "agent_offline",
  "agent_online",
  "command_result",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Remote actions a user can send to an agent. */
export const COMMAND_TYPES = [
  "instruction",
  "approve",
  "deny",
  "resume",
  "interrupt",
] as const;
export type CommandType = (typeof COMMAND_TYPES)[number];

export const COMMAND_STATUS = [
  "queued",
  "sent",
  "running",
  "done",
  "failed",
  "unsupported",
] as const;
export type CommandStatus = (typeof COMMAND_STATUS)[number];

/** How a session was discovered. */
export const DISCOVERERS = ["file-scan", "api", "hooks", "manual"] as const;
export type Discoverer = (typeof DISCOVERERS)[number];

/** Operating systems DeskPulse agents report. */
export const PLATFORM_LABELS: Record<string, string> = {
  win32: "Windows",
  darwin: "macOS",
  linux: "Linux",
};

/** Well-known local endpoints DeskPulse probes on each machine. */
export const OLLAMA_DEFAULT_URL = "http://127.0.0.1:11434";
export const DEFAULT_HUB_PORT = 8790;
export const PROTOCOL_VERSION = 1;