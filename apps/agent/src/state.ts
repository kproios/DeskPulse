/**
 * Persistent agent state: the agent id, its hub token and per-session scan
 * cursors. Stored as a small JSON file so restarts neither re-register nor
 * re-emit history.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import type { DiscoveredEvent } from "./sources/types.js";

export interface SessionCursor {
  /** Byte offset already processed in a transcript file. */
  cursor: number;
  /** File mtime (ms) when the cursor was last updated. */
  mtimeMs: number;
  /** Number of transcript lines processed (used for stable event ids). */
  lineNo: number;
  /** Last reported session state, for transition detection. */
  lastState?: string;
  /** Monotonic revision bumped whenever a session's content changes. */
  revision: number;
}

export interface AgentState {
  agentId: string;
  token?: string;
  registeredAt?: string;
  sessions: Record<string, SessionCursor>;
  /** Timeline events discovered but not yet delivered to the hub. */
  pendingEvents?: DiscoveredEvent[];
}

export class StateStore {
  constructor(private readonly dir: string) {}

  private get file(): string {
    return join(this.dir, "agent-state.json");
  }

  load(): AgentState {
    if (existsSync(this.file)) {
      try {
        const parsed = JSON.parse(readFileSync(this.file, "utf8")) as AgentState;
        if (parsed && typeof parsed === "object" && parsed.agentId) {
          parsed.sessions ??= {};
          parsed.pendingEvents ??= [];
          return parsed;
        }
      } catch {
        // fall through to a fresh state
      }
    }
    return {
      agentId: `agent-${hostname()}-${randomUUID().slice(0, 8)}`,
      sessions: {},
      pendingEvents: [],
    };
  }

  save(state: AgentState): void {
    try {
      mkdirSync(this.dir, { recursive: true });
      writeFileSync(this.file, JSON.stringify(state, null, 2), "utf8");
    } catch {
      // Best effort; the agent keeps running even if state cannot be written.
    }
  }
}