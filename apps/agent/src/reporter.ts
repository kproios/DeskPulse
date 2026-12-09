/**
 * The agent's reporting loop.
 *
 * Each tick: scan every enabled source for sessions and new timeline events,
 * bundle them into a heartbeat, and deliver it to the hub. Cursors are only
 * committed after a successful delivery, so events are never lost when the hub
 * is briefly unreachable (the hub de-duplicates by event id regardless).
 * Commands returned by the hub are executed and reported back.
 */

import { arch, hostname, networkInterfaces, platform } from "node:os";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  AgentHeartbeat,
  Command,
  Provider,
  SessionReport,
} from "@deskpulse/protocol";
import type { AgentConfig } from "./config.js";
import { executeCommand } from "./commands.js";
import type { StateStore } from "./state.js";
import type { AgentSource, DiscoveredEvent, DiscoveredSession } from "./sources/types.js";
import { ClaudeSource } from "./sources/claude.js";
import { CodexSource } from "./sources/codex.js";
import { OllamaSource } from "./sources/ollama.js";

const AGENT_VERSION = "0.1.0";
const PROTOCOL_VERSION = 1;
/** Maximum timeline events sent per heartbeat; the rest wait in the pending buffer. */
const MAX_EVENTS_PER_HEARTBEAT = 2500;

function collectAddresses(): string[] {
  const addrs: string[] = [];
  try {
    const ifaces = networkInterfaces();
    for (const [name, list] of Object.entries(ifaces)) {
      for (const a of list ?? []) {
        if (a.internal) continue;
        if (a.family === "IPv4") addrs.push(a.address);
        else if (a.family === "IPv6" && name.toLowerCase().includes("tailscale")) {
          addrs.push(a.address);
        }
      }
    }
  } catch {
    // ignore
  }
  return [...new Set(addrs)];
}

function fingerprint(s: DiscoveredSession): string {
  return JSON.stringify([
    s.state,
    s.usage?.totalTokens ?? null,
    s.usage?.inputTokens ?? null,
    s.usage?.outputTokens ?? null,
    s.currentTask ?? null,
    s.lastActivityAt ?? null,
    s.turnCount ?? null,
    s.title ?? null,
    s.model ?? null,
  ]);
}

function toSessionReport(s: DiscoveredSession, revision: number): SessionReport {
  return {
    sessionId: s.sessionId,
    provider: s.provider,
    nativeId: s.nativeId,
    title: s.title,
    projectName: s.projectName,
    cwd: s.cwd,
    gitBranch: s.gitBranch,
    model: s.model,
    state: s.state,
    stateConfidence: s.stateConfidence,
    startedAt: s.startedAt,
    lastActivityAt: s.lastActivityAt,
    currentTask: s.currentTask,
    turnCount: s.turnCount,
    usage: s.usage,
    discoverer: s.discoverer,
    revision,
  };
}

function toHeartbeatEvent(e: DiscoveredEvent): NonNullable<AgentHeartbeat["events"]>[number] {
  return {
    eventId: e.eventId,
    sessionId: e.sessionId,
    provider: e.provider,
    type: e.type,
    title: e.title,
    message: e.message,
    data: e.data,
    ts: e.ts,
  };
}

export class Reporter {
  private readonly sources: AgentSource[] = [];
  private readonly fingerprints = new Map<string, string>();
  private readonly revisions = new Map<string, number>();
  private readonly seenCommands = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly config: AgentConfig,
    private readonly stateStore: StateStore,
  ) {
    if (config.sources.claude) this.sources.push(new ClaudeSource(config.paths.claudeProjects));
    if (config.sources.codex) this.sources.push(new CodexSource(config.paths.codexHome, config.codexMaxSessions));
    if (config.sources.ollama) this.sources.push(new OllamaSource(config.ollamaUrl));
  }

  get state() {
    return this.stateStore.load();
  }

  private capabilities(): Provider[] {
    const caps: Provider[] = [];
    if (this.config.sources.claude) caps.push("claude-code");
    if (this.config.sources.codex) caps.push("codex");
    if (this.config.sources.ollama) caps.push("ollama");
    return caps;
  }

  private async post(path: string, body: unknown, withAuth: boolean): Promise<Response> {
    const state = this.stateStore.load();
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (withAuth && state.token) headers.authorization = `Bearer ${state.token}`;
    return await fetch(`${this.config.hubUrl}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.config.heartbeatTimeoutMs),
    });
  }

  private async ensureRegistered(): Promise<boolean> {
    const state = this.stateStore.load();
    if (state.token) return true;
    const body = {
      agentId: state.agentId,
      name: this.config.agentName || `Agent on ${hostname()}`,
      machine: {
        name: hostname(),
        platform: platform(),
        arch: arch(),
        hostname: hostname(),
        addresses: collectAddresses(),
      },
      capabilities: this.capabilities(),
      version: AGENT_VERSION,
      protocolVersion: PROTOCOL_VERSION,
    };
    try {
      const res = await this.post("/api/ingest/register", body, false);
      if (!res.ok) return false;
      const data = (await res.json()) as { token: string };
      const s = this.stateStore.load();
      s.token = data.token;
      s.registeredAt = new Date().toISOString();
      this.stateStore.save(s);
      return true;
    } catch {
      return false;
    }
  }

  private loadAllowances(): AgentHeartbeat["allowances"] {
    const file = join(this.config.stateDir, "allowances.json");
    if (!existsSync(file)) return undefined;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // ignore
    }
    return undefined;
  }

  async tick(): Promise<void> {
    if (!(await this.ensureRegistered())) return;

    const state = this.stateStore.load();
    // Work on a copy of the cursors; commit only after a successful delivery.
    const cursors = Object.fromEntries(
      Object.entries(state.sessions).map(([k, v]) => [k, { ...v }]),
    );

    const sessions: DiscoveredSession[] = [];
    const events: DiscoveredEvent[] = [];
    const ctx = {
      activeWindowMs: this.config.activeWindowMs,
      now: Date.now(),
      cursors,
    };
    for (const source of this.sources) {
      try {
        const result = await source.scan(ctx);
        sessions.push(...result.sessions);
        events.push(...result.events);
      } catch {
        // A failing source must not break the whole tick.
      }
    }

    const sessionReports: SessionReport[] = [];
    for (const s of sessions) {
      const fp = fingerprint(s);
      const prevFp = this.fingerprints.get(s.sessionId);
      const prevRev = this.revisions.get(s.sessionId) ?? 0;
      let revision = prevRev;
      if (!prevFp || prevFp !== fp) revision = prevRev + 1;
      this.fingerprints.set(s.sessionId, fp);
      this.revisions.set(s.sessionId, revision);
      sessionReports.push(toSessionReport(s, revision));
    }

    // Merge newly discovered events into a persisted pending buffer and
    // deliver them in bounded batches so a large backfill cannot exceed the
    // hub's request size. Undelivered events survive agent restarts.
    const pending = new Map<string, DiscoveredEvent>();
    for (const e of state.pendingEvents ?? []) pending.set(e.eventId, e);
    for (const e of events) pending.set(e.eventId, e);
    const pendingList = [...pending.values()].sort((a, b) => a.ts.localeCompare(b.ts));
    const batch = pendingList.slice(0, MAX_EVENTS_PER_HEARTBEAT);

    const heartbeat: AgentHeartbeat = {
      agentId: state.agentId,
      serverTime: new Date().toISOString(),
      status: "online",
      sessions: sessionReports,
      events: batch.map(toHeartbeatEvent),
      allowances: this.loadAllowances(),
    };

    let res: Response;
    try {
      res = await this.post("/api/ingest/heartbeat", heartbeat, true);
    } catch {
      return; // hub unreachable; retry next tick without committing cursors
    }

    if (res.status === 401) {
      // Token rejected; drop it and re-register on the next tick.
      const s = this.stateStore.load();
      s.token = undefined;
      this.stateStore.save(s);
      return;
    }
    if (!res.ok) return;

    // Commit cursors and the remaining pending events after successful delivery.
    const committed = this.stateStore.load();
    committed.sessions = cursors;
    committed.pendingEvents = pendingList.slice(batch.length);
    this.stateStore.save(committed);

    let result: { commands?: Command[] };
    try {
      result = (await res.json()) as { commands?: Command[] };
    } catch {
      result = { commands: [] };
    }

    for (const cmd of result.commands ?? []) {
      if (this.seenCommands.has(cmd.id)) continue;
      this.seenCommands.add(cmd.id);
      void this.runCommand(cmd);
    }
  }

  private async runCommand(cmd: Command): Promise<void> {
    let outcome;
    try {
      outcome = await executeCommand(cmd, this.config);
    } catch (err) {
      outcome = { status: "failed" as const, error: String(err) };
    }
    try {
      await this.post("/api/ingest/command-result", {
        agentId: this.stateStore.load().agentId,
        commandId: cmd.id,
        status: outcome.status,
        result: outcome.result,
        error: outcome.error,
      }, true);
    } catch {
      // best effort
    }
  }

  start(): void {
    if (this.timer) return;
    this.running = true;
    const loop = async (): Promise<void> => {
      if (!this.running) return;
      await this.tick().catch(() => undefined);
      if (this.running) this.timer = setTimeout(() => void loop(), this.config.scanIntervalMs);
    };
    void loop();
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}