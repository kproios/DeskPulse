/**
 * Shared types for agent data sources. Each source (Claude Code, Codex,
 * Ollama, …) discovers sessions and timeline events on the local machine and
 * returns them in this common shape.
 */

import type {
  Confidence,
  Discoverer,
  EventType,
  Provider,
  SessionState,
  TokenUsage,
} from "@deskpulse/protocol";
import type { SessionCursor } from "../state.js";

export interface DiscoveredSession {
  sessionId: string;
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
  currentTask?: string;
  turnCount?: number;
  usage?: TokenUsage;
  discoverer: Discoverer;
}

export interface DiscoveredEvent {
  eventId: string;
  sessionId?: string;
  provider?: Provider;
  type: EventType;
  title?: string;
  message?: string;
  data?: Record<string, unknown>;
  ts: string;
}

export interface ScanResult {
  sessions: DiscoveredSession[];
  events: DiscoveredEvent[];
}

export interface ScanContext {
  /** Milliseconds of freshness that count as "active". */
  activeWindowMs: number;
  now: number;
  /** Per-session scan cursors, keyed by session id. Sources update these. */
  cursors: Record<string, SessionCursor>;
}

export interface AgentSource {
  name: string;
  providers: readonly Provider[];
  scan(ctx: ScanContext): Promise<ScanResult>;
}

/** Build a stable, content-derived event id so re-scans never duplicate. */
export function eventId(parts: Array<string | number | undefined>): string {
  return parts
    .map((p) => String(p ?? ""))
    .join(":")
    .replace(/[^a-zA-Z0-9:._-]/g, "_");
}