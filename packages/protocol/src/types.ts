/**
 * DeskPulse shared data model.
 *
 * Everything the hub stores, the agents report and the web app renders is
 * typed here. Usage figures always carry a {@link Confidence} so the UI can
 * tell measured numbers apart from estimates and honest gaps.
 */

import type {
  AttentionReason,
  CommandStatus,
  CommandType,
  Confidence,
  Discoverer,
  EventType,
  NotificationType,
  Provider,
  SessionState,
} from "./constants.js";

/** Token accounting for a session, read from transcripts or an API. */
export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  thinkingTokens?: number;
  totalTokens?: number;
  requestCount?: number;
  confidence: Confidence;
  note?: string;
}

/** A derived cost estimate computed from measured tokens and configured prices. */
export interface CostEstimate {
  currency: "USD";
  inputUsd?: number;
  outputUsd?: number;
  cacheReadUsd?: number;
  cacheWriteUsd?: number;
  totalUsd?: number;
  confidence: Confidence;
  note?: string;
}

/** A subscription allowance or rate-limit window, where a source exposes one. */
export interface Allowance {
  label: string;
  provider: Provider;
  /** Percent of the allowance used, 0-100, when known. */
  usedPercent?: number;
  /** Percent remaining, 0-100, when known. */
  remainingPercent?: number;
  /** ISO timestamp when the window resets, when known. */
  resetsAt?: string;
  /** Human label for the window, e.g. "5-hour" or "weekly". */
  windowLabel?: string;
  confidence: Confidence;
  /** Where the figure came from, e.g. "anthropic API" or "local config". */
  source?: string;
}

/** A computer running one or more agents. */
export interface MachineInfo {
  id: string;
  name: string;
  platform: string;
  platformLabel: string;
  arch?: string;
  hostname?: string;
  /** LAN / Tailscale addresses observed at last heartbeat. */
  addresses?: string[];
  online: boolean;
  lastSeenAt?: string;
  agentVersion?: string;
  agentCount?: number;
}

/** An agent daemon running on a machine. One daemon can serve many providers. */
export interface AgentInfo {
  id: string;
  name: string;
  machineId: string;
  /** Providers this agent can discover and report on. */
  capabilities: Provider[];
  version?: string;
  status: "online" | "offline" | "degraded";
  lastHeartbeatAt?: string;
  sessionCount?: number;
  activeCount?: number;
  errorCount?: number;
}

/** A discovered AI-agent session. */
export interface SessionSummary {
  /** Stable id: `${provider}:${nativeId}`. */
  id: string;
  agentId: string;
  machineId: string;
  provider: Provider;
  nativeId?: string;
  title?: string;
  projectName?: string;
  cwd?: string;
  gitBranch?: string;
  model?: string;
  state: SessionState;
  stateConfidence: Confidence;
  startedAt?: string;
  lastActivityAt?: string;
  /** Best-effort one-line description of what the session is doing. */
  currentTask?: string;
  turnCount?: number;
  usage?: TokenUsage;
  cost?: CostEstimate;
  allowance?: Allowance;
  attention?: AttentionReason[];
  discoverer: Discoverer;
  /** True once the user has viewed this session; drives "new since last check". */
  seen?: boolean;
}

/** An entry on the unified activity timeline. */
export interface AgentEvent {
  id: string;
  agentId: string;
  machineId?: string;
  sessionId?: string;
  provider?: Provider;
  type: EventType;
  title?: string;
  message?: string;
  data?: Record<string, unknown>;
  ts: string;
}

/** A remote action requested from the web app and executed by an agent. */
export interface Command {
  id: string;
  sessionId: string;
  agentId: string;
  type: CommandType;
  payload?: Record<string, unknown>;
  status: CommandStatus;
  createdAt: string;
  updatedAt: string;
  result?: string;
  error?: string;
}

/** A user-facing notification. */
export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  body?: string;
  sessionId?: string;
  agentId?: string;
  ts: string;
  read: boolean;
}

/** Aggregated usage across sessions for a time window. */
export interface UsageTotals {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  thinkingTokens?: number;
  totalTokens?: number;
  requestCount?: number;
  confidence: Confidence;
}

export interface UsageByModel {
  model: string;
  provider: Provider;
  totals: UsageTotals;
  cost?: CostEstimate;
  sessions: number;
}

export interface UsageSummary {
  windowHours: number;
  generatedAt: string;
  totals: UsageTotals;
  cost?: CostEstimate;
  byProvider: Array<{ provider: Provider; totals: UsageTotals; cost?: CostEstimate }>;
  byModel: UsageByModel[];
  allowances: Allowance[];
  /** Per-day token totals for sparklines, newest last. */
  daily: Array<{ date: string; totalTokens?: number; confidence: Confidence }>;
}

/** The full state snapshot pushed to connected web clients. */
export interface HubSnapshot {
  protocolVersion: number;
  serverTime: string;
  machines: MachineInfo[];
  agents: AgentInfo[];
  sessions: SessionSummary[];
  recentEvents: AgentEvent[];
  notifications: Notification[];
  usage: UsageSummary;
  /** ISO timestamp of the user's last "checked in"; drives the unread count. */
  lastCheckedAt: string | null;
  unreadCount: number;
  /** Counts by session state for quick status pills. */
  statusCounts: Record<SessionState, number>;
}

/** A partial update streamed over the WebSocket after the initial snapshot. */
export interface HubDelta {
  serverTime: string;
  sessions?: SessionSummary[];
  events?: AgentEvent[];
  notifications?: Notification[];
  agents?: AgentInfo[];
  machines?: MachineInfo[];
  usage?: UsageSummary;
  statusCounts?: Record<SessionState, number>;
  unreadCount?: number;
}