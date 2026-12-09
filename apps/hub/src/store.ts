/**
 * Data access and business logic for the hub.
 *
 * The store owns every read and write against SQLite and turns raw rows into
 * the protocol types the web app consumes. Usage figures are summed from
 * measured session data; daily trends are accumulated from observed usage
 * deltas so nothing is invented.
 */

import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import {
  PLATFORM_LABELS,
  SESSION_STATES,
  type AgentEvent,
  type AgentInfo,
  type AgentRegister,
  type Allowance,
  type AttentionReason,
  type Command,
  type Confidence,
  type CostEstimate,
  type HubSnapshot,
  type MachineInfo,
  type Notification,
  type SessionState,
  type SessionSummary,
  type TokenUsage,
  type UsageByModel,
  type UsageSummary,
  type UsageTotals,
} from "@deskpulse/protocol";
import type { HubConfig } from "./config.js";

const nowIso = (): string => new Date().toISOString();
const uid = (): string => randomUUID();

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || value.trim() === "") return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

/** Sum a list of per-session usage objects into one total. */
export function sumUsage(list: TokenUsage[]): UsageTotals {
  const totals: UsageTotals = { confidence: "unavailable" };
  let anyMeasured = false;
  let anyEstimated = false;
  for (const u of list) {
    if (u.confidence === "measured") anyMeasured = true;
    else if (u.confidence === "estimated") anyEstimated = true;
    totals.inputTokens = (totals.inputTokens ?? 0) + (u.inputTokens ?? 0);
    totals.outputTokens = (totals.outputTokens ?? 0) + (u.outputTokens ?? 0);
    totals.cacheReadTokens = (totals.cacheReadTokens ?? 0) + (u.cacheReadTokens ?? 0);
    totals.cacheWriteTokens = (totals.cacheWriteTokens ?? 0) + (u.cacheWriteTokens ?? 0);
    totals.thinkingTokens = (totals.thinkingTokens ?? 0) + (u.thinkingTokens ?? 0);
    totals.requestCount = (totals.requestCount ?? 0) + (u.requestCount ?? 0);
  }
  const hasAny =
    (totals.inputTokens ?? 0) +
      (totals.outputTokens ?? 0) +
      (totals.cacheReadTokens ?? 0) +
      (totals.cacheWriteTokens ?? 0) >
    0;
  if (hasAny) {
    totals.totalTokens =
      (totals.inputTokens ?? 0) +
      (totals.outputTokens ?? 0) +
      (totals.cacheReadTokens ?? 0) +
      (totals.cacheWriteTokens ?? 0);
    totals.confidence = anyMeasured ? "measured" : anyEstimated ? "estimated" : "unavailable";
  }
  return totals;
}

/** Compute a cost estimate from token totals using configured prices. */
export function estimateCost(
  totals: UsageTotals,
  pricing: HubConfig["pricing"],
): CostEstimate | undefined {
  const hasPrice =
    pricing.inputPerMtok !== undefined ||
    pricing.outputPerMtok !== undefined ||
    pricing.cacheReadPerMtok !== undefined ||
    pricing.cacheWritePerMtok !== undefined;
  if (!hasPrice || totals.confidence === "unavailable") return undefined;
  const m = 1_000_000;
  const cost: CostEstimate = {
    currency: "USD",
    confidence: "estimated",
    note: "Estimated from measured tokens and configured per-million-token prices.",
  };
  let total = 0;
  if (pricing.inputPerMtok !== undefined) {
    cost.inputUsd = ((totals.inputTokens ?? 0) / m) * pricing.inputPerMtok;
    total += cost.inputUsd;
  }
  if (pricing.outputPerMtok !== undefined) {
    cost.outputUsd = ((totals.outputTokens ?? 0) / m) * pricing.outputPerMtok;
    total += cost.outputUsd;
  }
  if (pricing.cacheReadPerMtok !== undefined) {
    cost.cacheReadUsd = ((totals.cacheReadTokens ?? 0) / m) * pricing.cacheReadPerMtok;
    total += cost.cacheReadUsd;
  }
  if (pricing.cacheWritePerMtok !== undefined) {
    cost.cacheWriteUsd = ((totals.cacheWriteTokens ?? 0) / m) * pricing.cacheWritePerMtok;
    total += cost.cacheWriteUsd;
  }
  cost.totalUsd = total;
  return cost;
}

export interface SessionUpsertResult {
  created: boolean;
  changed: boolean;
}

export class Store {
  constructor(
    private readonly db: DatabaseSync,
    private readonly config: HubConfig,
  ) {}

  // --- meta -----------------------------------------------------------------

  getMeta(key: string): string | undefined {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as
      | { value: string }
      | undefined;
    return row?.value;
  }

  setMeta(key: string, value: string): void {
    this.db
      .prepare(
        "INSERT INTO meta (key, value) VALUES (?, ?) " +
          "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(key, value);
  }

  // --- agents ---------------------------------------------------------------

  upsertAgent(reg: AgentRegister, tokenHash: string): { created: boolean } {
    const existing = this.db
      .prepare("SELECT id FROM agents WHERE id = ?")
      .get(reg.agentId) as { id: string } | undefined;
    const machineId = machineIdFrom(reg);
    const ts = nowIso();
    if (existing) {
      this.db
        .prepare(
          `UPDATE agents SET name=?, machine_id=?, machine_name=?, platform=?, arch=?, hostname=?,
             addresses=?, capabilities=?, version=?, token_hash=?, status='online', last_heartbeat_at=?
           WHERE id=?`,
        )
        .run(
          reg.name,
          machineId,
          reg.machine.name,
          reg.machine.platform,
          reg.machine.arch ?? null,
          reg.machine.hostname ?? null,
          JSON.stringify(reg.machine.addresses ?? []),
          JSON.stringify(reg.capabilities ?? []),
          reg.version ?? null,
          tokenHash,
          ts,
          reg.agentId,
        );
      this.upsertMachine(reg, machineId, true);
      return { created: false };
    }
    this.db
      .prepare(
        `INSERT INTO agents (id, name, machine_id, machine_name, platform, arch, hostname,
           addresses, capabilities, version, token_hash, status, last_heartbeat_at, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?, 'online', ?, ?)`,
      )
      .run(
        reg.agentId,
        reg.name,
        machineId,
        reg.machine.name,
        reg.machine.platform,
        reg.machine.arch ?? null,
        reg.machine.hostname ?? null,
        JSON.stringify(reg.machine.addresses ?? []),
        JSON.stringify(reg.capabilities ?? []),
        reg.version ?? null,
        tokenHash,
        ts,
        ts,
      );
    this.upsertMachine(reg, machineId, true);
    return { created: true };
  }

  private upsertMachine(reg: AgentRegister, machineId: string, online: boolean): void {
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO machines (id, name, platform, platform_label, arch, hostname, addresses,
           online, last_seen_at, agent_version)
         VALUES (?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           name=excluded.name, platform=excluded.platform, platform_label=excluded.platform_label,
           arch=excluded.arch, hostname=excluded.hostname, addresses=excluded.addresses,
           online=excluded.online, last_seen_at=excluded.last_seen_at, agent_version=excluded.agent_version`,
      )
      .run(
        machineId,
        reg.machine.name,
        reg.machine.platform,
        PLATFORM_LABELS[reg.machine.platform] ?? reg.machine.platform,
        reg.machine.arch ?? null,
        reg.machine.hostname ?? null,
        JSON.stringify(reg.machine.addresses ?? []),
        online ? 1 : 0,
        ts,
        reg.version ?? null,
      );
  }

  getAgentById(id: string): AgentInfo | undefined {
    const row = this.db.prepare("SELECT * FROM agents WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapAgent(row) : undefined;
  }

  getAgentByTokenHash(hash: string): AgentInfo | undefined {
    const row = this.db.prepare("SELECT * FROM agents WHERE token_hash = ?").get(hash) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapAgent(row) : undefined;
  }

  listAgents(): AgentInfo[] {
    const rows = this.db.prepare("SELECT * FROM agents ORDER BY name").all() as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => this.mapAgent(r));
  }

  touchAgent(agentId: string, online = true): void {
    this.db
      .prepare(
        "UPDATE agents SET status=?, last_heartbeat_at=? WHERE id=?",
      )
      .run(online ? "online" : "offline", nowIso(), agentId);
    if (online) {
      this.db
        .prepare(
          `UPDATE machines SET online=1, last_seen_at=?
           WHERE id=(SELECT machine_id FROM agents WHERE id=?)`,
        )
        .run(nowIso(), agentId);
    }
  }

  markStaleAgentsOffline(timeoutMs: number): string[] {
    const cutoff = new Date(Date.now() - timeoutMs).toISOString();
    const rows = this.db
      .prepare(
        "SELECT id FROM agents WHERE status='online' AND (last_heartbeat_at IS NULL OR last_heartbeat_at < ?)",
      )
      .all(cutoff) as Array<{ id: string }>;
    if (rows.length === 0) return [];
    this.db
      .prepare(
        "UPDATE agents SET status='offline' WHERE status='online' AND (last_heartbeat_at IS NULL OR last_heartbeat_at < ?)",
      )
      .run(cutoff);
    const ids = rows.map((r) => r.id);
    // Mark their machines offline too.
    for (const id of ids) {
      this.db
        .prepare(
          `UPDATE machines SET online=0 WHERE id IN (
             SELECT machine_id FROM agents WHERE id = ?
           )`,
        )
        .run(id);
    }
    return ids;
  }

  // --- machines -------------------------------------------------------------

  listMachines(): MachineInfo[] {
    const rows = this.db.prepare("SELECT * FROM machines ORDER BY name").all() as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => this.mapMachine(r));
  }

  // --- sessions -------------------------------------------------------------

  upsertSession(
    report: SessionReportLike,
    agentId: string,
    machineId: string,
  ): SessionUpsertResult {
    const ts = nowIso();
    const existing = this.db
      .prepare("SELECT * FROM sessions WHERE id = ?")
      .get(report.sessionId) as Record<string, unknown> | undefined;
    const created = !existing;

    // Detect real content changes so unchanged sessions are not rebroadcast.
    const incomingHash = hashSessionFields(canonicalFromReport(report));
    let changed = created;
    if (existing) {
      changed = hashSessionFields(canonicalFromRow(existing)) !== incomingHash;
    }

    const newTotal = usageTotal(report.usage);
    let delta = 0;
    if (existing) {
      const oldTotal = usageTotal(parseJson<TokenUsage | undefined>(existing.usage, undefined));
      if (newTotal !== undefined && oldTotal !== undefined && newTotal > oldTotal) {
        delta = newTotal - oldTotal;
      }
    }

    if (created || changed) {
      this.db
        .prepare(
          `INSERT INTO sessions (id, agent_id, machine_id, provider, native_id, title, project_name,
             cwd, git_branch, model, state, state_confidence, started_at, last_activity_at, current_task,
             turn_count, usage, attention, discoverer, revision, seen, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET
             agent_id=excluded.agent_id, machine_id=excluded.machine_id, provider=excluded.provider,
             native_id=excluded.native_id, title=excluded.title, project_name=excluded.project_name,
             cwd=excluded.cwd, git_branch=excluded.git_branch, model=excluded.model,
             state=excluded.state, state_confidence=excluded.state_confidence,
             started_at=excluded.started_at, last_activity_at=excluded.last_activity_at,
             current_task=excluded.current_task, turn_count=excluded.turn_count, usage=excluded.usage,
             attention=excluded.attention, discoverer=excluded.discoverer, revision=excluded.revision,
             updated_at=excluded.updated_at`,
        )
        .run(
          report.sessionId,
          agentId,
          machineId,
          report.provider,
          report.nativeId ?? null,
          report.title ?? null,
          report.projectName ?? null,
          report.cwd ?? null,
          report.gitBranch ?? null,
          report.model ?? null,
          report.state,
          report.stateConfidence,
          report.startedAt ?? null,
          report.lastActivityAt ?? null,
          report.currentTask ?? null,
          report.turnCount ?? null,
          JSON.stringify(report.usage ?? null),
          JSON.stringify(attentionFor(report.state)),
          report.discoverer,
          report.revision,
          0,
          ts,
          ts,
        );

      if (delta > 0) this.recordUsageDelta(todayKey(), delta);
    }
    return { created, changed };
  }

  getSession(id: string): SessionSummary | undefined {
    const row = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapSession(row) : undefined;
  }

  listSessions(): SessionSummary[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM sessions
         ORDER BY CASE state
           WHEN 'error' THEN 0 WHEN 'waiting' THEN 1 WHEN 'working' THEN 2
           WHEN 'completed' THEN 3 ELSE 4 END,
           last_activity_at DESC`,
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapSession(r));
  }

  markSessionSeen(id: string): void {
    this.db.prepare("UPDATE sessions SET seen = 1 WHERE id = ?").run(id);
  }

  endSession(id: string): void {
    this.db
      .prepare("UPDATE sessions SET state = 'completed', updated_at = ? WHERE id = ?")
      .run(nowIso(), id);
  }

  sessionsByAgent(agentId: string): SessionSummary[] {
    const rows = this.db
      .prepare("SELECT * FROM sessions WHERE agent_id = ?")
      .all(agentId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapSession(r));
  }

  // --- events ---------------------------------------------------------------

  appendEvent(event: AgentEventLike): boolean {
    const result = this.db
      .prepare(
        `INSERT OR IGNORE INTO events (id, agent_id, machine_id, session_id, provider, type,
           title, message, data, ts)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        event.id,
        event.agentId,
        event.machineId ?? null,
        event.sessionId ?? null,
        event.provider ?? null,
        event.type,
        event.title ?? null,
        event.message ?? null,
        event.data ? JSON.stringify(event.data) : null,
        event.ts,
      );
    return result.changes > 0;
  }

  listEvents(opts: { sessionId?: string; since?: string; limit?: number } = {}): AgentEvent[] {
    const clauses: string[] = [];
    const params: string[] = [];
    if (opts.sessionId) {
      clauses.push("session_id = ?");
      params.push(opts.sessionId);
    }
    if (opts.since) {
      clauses.push("ts > ?");
      params.push(opts.since);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = Math.min(Math.max(opts.limit ?? 200, 1), 1000);
    const rows = this.db
      .prepare(`SELECT * FROM events ${where} ORDER BY ts DESC LIMIT ?`)
      .all(...params, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapEvent(r));
  }

  // --- usage daily ----------------------------------------------------------

  recordUsageDelta(dateKey: string, delta: number): void {
    this.db
      .prepare(
        `INSERT INTO usage_daily (date, total_tokens) VALUES (?, ?)
         ON CONFLICT(date) DO UPDATE SET total_tokens = total_tokens + excluded.total_tokens`,
      )
      .run(dateKey, delta);
  }

  getDailyUsage(days: number): Array<{ date: string; totalTokens: number }> {
    const rows = this.db
      .prepare("SELECT date, total_tokens FROM usage_daily ORDER BY date DESC LIMIT ?")
      .all(days) as Array<{ date: string; total_tokens: number }>;
    return rows
      .map((r) => ({ date: r.date, totalTokens: r.total_tokens }))
      .reverse();
  }

  // --- allowances -----------------------------------------------------------

  upsertAllowance(a: AllowanceReport): void {
    this.db
      .prepare(
        `INSERT INTO allowances (provider, label, used_percent, remaining_percent, resets_at,
           window_label, confidence, source, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?)
         ON CONFLICT(provider) DO UPDATE SET
           label=excluded.label, used_percent=excluded.used_percent,
           remaining_percent=excluded.remaining_percent, resets_at=excluded.resets_at,
           window_label=excluded.window_label, confidence=excluded.confidence,
           source=excluded.source, updated_at=excluded.updated_at`,
      )
      .run(
        a.provider,
        a.label,
        a.usedPercent ?? null,
        a.remainingPercent ?? null,
        a.resetsAt ?? null,
        a.windowLabel ?? null,
        a.confidence,
        a.source ?? null,
        nowIso(),
      );
  }

  listAllowances(): Allowance[] {
    const rows = this.db.prepare("SELECT * FROM allowances").all() as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => ({
      provider: r.provider as Allowance["provider"],
      label: String(r.label),
      usedPercent: (r.used_percent as number | null) ?? undefined,
      remainingPercent: (r.remaining_percent as number | null) ?? undefined,
      resetsAt: (r.resets_at as string | null) ?? undefined,
      windowLabel: (r.window_label as string | null) ?? undefined,
      confidence: r.confidence as Confidence,
      source: (r.source as string | null) ?? undefined,
    }));
  }

  // --- notifications --------------------------------------------------------

  addNotification(n: Omit<Notification, "id" | "ts" | "read"> & { ts?: string }): Notification {
    const notification: Notification = {
      id: uid(),
      type: n.type,
      title: n.title,
      body: n.body,
      sessionId: n.sessionId,
      agentId: n.agentId,
      ts: n.ts ?? nowIso(),
      read: false,
    };
    this.db
      .prepare(
        `INSERT INTO notifications (id, type, title, body, session_id, agent_id, ts, read)
         VALUES (?,?,?,?,?,?,?,0)`,
      )
      .run(
        notification.id,
        notification.type,
        notification.title,
        notification.body ?? null,
        notification.sessionId ?? null,
        notification.agentId ?? null,
        notification.ts,
      );
    return notification;
  }

  listNotifications(limit = 50): Notification[] {
    const rows = this.db
      .prepare("SELECT * FROM notifications ORDER BY ts DESC LIMIT ?")
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapNotification(r));
  }

  unreadCount(): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS c FROM notifications WHERE read = 0")
      .get() as { c: number };
    return row.c;
  }

  markAllNotificationsRead(): void {
    this.db.prepare("UPDATE notifications SET read = 1 WHERE read = 0").run();
  }

  /** Record the user's last check-in; returns the previous value. */
  markChecked(): string | null {
    const previous = this.getMeta("lastCheckedAt") ?? null;
    this.setMeta("lastCheckedAt", nowIso());
    this.markAllNotificationsRead();
    return previous;
  }

  // --- commands -------------------------------------------------------------

  createCommand(cmd: Omit<Command, "id" | "createdAt" | "updatedAt">): Command {
    const command: Command = {
      ...cmd,
      id: uid(),
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    this.db
      .prepare(
        `INSERT INTO commands (id, session_id, agent_id, type, payload, status, result, error,
           created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        command.id,
        command.sessionId,
        command.agentId,
        command.type,
        command.payload ? JSON.stringify(command.payload) : null,
        command.status,
        command.result ?? null,
        command.error ?? null,
        command.createdAt,
        command.updatedAt,
      );
    return command;
  }

  getCommand(id: string): Command | undefined {
    const row = this.db.prepare("SELECT * FROM commands WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapCommand(row) : undefined;
  }

  /** Commands queued or sent to an agent that has not finished them. */
  listPendingCommands(agentId: string): Command[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM commands WHERE agent_id = ? AND status IN ('queued','sent','running') ORDER BY created_at",
      )
      .all(agentId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapCommand(r));
  }

  updateCommand(id: string, status: Command["status"], result?: string, error?: string): void {
    this.db
      .prepare("UPDATE commands SET status = ?, result = ?, error = ?, updated_at = ? WHERE id = ?")
      .run(status, result ?? null, error ?? null, nowIso(), id);
  }

  // --- push subscriptions ---------------------------------------------------

  addPushSubscription(endpoint: string, keys: Record<string, string>): void {
    this.db
      .prepare(
        `INSERT INTO push_subscriptions (endpoint, keys, created_at) VALUES (?,?,?)
         ON CONFLICT(endpoint) DO UPDATE SET keys = excluded.keys`,
      )
      .run(endpoint, JSON.stringify(keys), nowIso());
  }

  listPushSubscriptions(): Array<{ endpoint: string; keys: Record<string, string> }> {
    const rows = this.db.prepare("SELECT * FROM push_subscriptions").all() as Array<{
      endpoint: string;
      keys: string;
    }>;
    return rows.map((r) => ({ endpoint: r.endpoint, keys: parseJson(r.keys, {}) }));
  }

  removePushSubscription(endpoint: string): void {
    this.db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(endpoint);
  }

  // --- aggregation ----------------------------------------------------------

  buildUsage(): UsageSummary {
    const sessions = this.listSessions();
    const usages: TokenUsage[] = [];
    const providerGroups = new Map<string, TokenUsage[]>();
    const modelGroups = new Map<string, { provider: string; usages: TokenUsage[]; sessions: number }>();

    for (const s of sessions) {
      if (!s.usage) continue;
      usages.push(s.usage);
      const pg = providerGroups.get(s.provider) ?? [];
      pg.push(s.usage);
      providerGroups.set(s.provider, pg);
      const modelKey = `${s.provider}::${s.model ?? "unknown"}`;
      const mg = modelGroups.get(modelKey) ?? { provider: s.provider, usages: [], sessions: 0 };
      mg.usages.push(s.usage);
      mg.sessions += 1;
      modelGroups.set(modelKey, mg);
    }

    const totals = sumUsage(usages);
    const byProvider = [...providerGroups.entries()].map(([provider, list]) => {
      const t = sumUsage(list);
      return {
        provider: provider as UsageByModel["provider"],
        totals: t,
        cost: estimateCost(t, this.config.pricing),
      };
    });
    const byModel: UsageByModel[] = [...modelGroups.entries()].map(([key, g]) => {
      const t = sumUsage(g.usages);
      return {
        model: key.split("::")[1] ?? "unknown",
        provider: g.provider as UsageByModel["provider"],
        totals: t,
        cost: estimateCost(t, this.config.pricing),
        sessions: g.sessions,
      };
    });
    byModel.sort((a, b) => (b.totals.totalTokens ?? 0) - (a.totals.totalTokens ?? 0));

    const daily = this.getDailyUsage(14).map((d) => ({
      date: d.date,
      totalTokens: d.totalTokens,
      confidence: "measured" as const,
    }));

    return {
      windowHours: 24 * 30,
      generatedAt: nowIso(),
      totals,
      cost: estimateCost(totals, this.config.pricing),
      byProvider,
      byModel,
      allowances: this.listAllowances(),
      daily,
    };
  }

  buildSnapshot(): HubSnapshot {
    const agents = this.listAgents();
    const sessions = this.listSessions();

    // Enrich agents with session counts.
    const sessionsByAgent = new Map<string, { total: number; active: number; errors: number }>();
    for (const s of sessions) {
      const agg = sessionsByAgent.get(s.agentId) ?? { total: 0, active: 0, errors: 0 };
      agg.total += 1;
      if (s.state === "working" || s.state === "waiting") agg.active += 1;
      if (s.state === "error") agg.errors += 1;
      sessionsByAgent.set(s.agentId, agg);
    }
    const enrichedAgents = agents.map((a) => {
      const agg = sessionsByAgent.get(a.id);
      return {
        ...a,
        sessionCount: agg?.total ?? 0,
        activeCount: agg?.active ?? 0,
        errorCount: agg?.errors ?? 0,
      };
    });

    const statusCounts = Object.fromEntries(SESSION_STATES.map((s) => [s, 0])) as Record<
      SessionState,
      number
    >;
    for (const s of sessions) statusCounts[s.state] = (statusCounts[s.state] ?? 0) + 1;

    return {
      protocolVersion: 1,
      serverTime: nowIso(),
      machines: this.listMachines(),
      agents: enrichedAgents,
      sessions,
      recentEvents: this.listEvents({ limit: 100 }),
      notifications: this.listNotifications(50),
      usage: this.buildUsage(),
      lastCheckedAt: this.getMeta("lastCheckedAt") ?? null,
      unreadCount: this.unreadCount(),
      statusCounts,
    };
  }

  // --- row mappers ----------------------------------------------------------

  private mapAgent(row: Record<string, unknown>): AgentInfo {
    return {
      id: String(row.id),
      name: String(row.name),
      machineId: String(row.machine_id),
      capabilities: parseJson(row.capabilities, []),
      version: (row.version as string | null) ?? undefined,
      status: row.status as AgentInfo["status"],
      lastHeartbeatAt: (row.last_heartbeat_at as string | null) ?? undefined,
    };
  }

  private mapMachine(row: Record<string, unknown>): MachineInfo {
    return {
      id: String(row.id),
      name: String(row.name),
      platform: String(row.platform),
      platformLabel: String(row.platform_label),
      arch: (row.arch as string | null) ?? undefined,
      hostname: (row.hostname as string | null) ?? undefined,
      addresses: parseJson(row.addresses, []),
      online: Number(row.online) === 1,
      lastSeenAt: (row.last_seen_at as string | null) ?? undefined,
      agentVersion: (row.agent_version as string | null) ?? undefined,
    };
  }

  private mapSession(row: Record<string, unknown>): SessionSummary {
    return {
      id: String(row.id),
      agentId: String(row.agent_id),
      machineId: String(row.machine_id),
      provider: row.provider as SessionSummary["provider"],
      nativeId: (row.native_id as string | null) ?? undefined,
      title: (row.title as string | null) ?? undefined,
      projectName: (row.project_name as string | null) ?? undefined,
      cwd: (row.cwd as string | null) ?? undefined,
      gitBranch: (row.git_branch as string | null) ?? undefined,
      model: (row.model as string | null) ?? undefined,
      state: row.state as SessionState,
      stateConfidence: row.state_confidence as Confidence,
      startedAt: (row.started_at as string | null) ?? undefined,
      lastActivityAt: (row.last_activity_at as string | null) ?? undefined,
      currentTask: (row.current_task as string | null) ?? undefined,
      turnCount: (row.turn_count as number | null) ?? undefined,
      usage: parseJson<TokenUsage | undefined>(row.usage, undefined),
      attention: parseJson<AttentionReason[]>(row.attention, []),
      discoverer: row.discoverer as SessionSummary["discoverer"],
      seen: Number(row.seen) === 1,
    };
  }

  private mapEvent(row: Record<string, unknown>): AgentEvent {
    return {
      id: String(row.id),
      agentId: String(row.agent_id),
      machineId: (row.machine_id as string | null) ?? undefined,
      sessionId: (row.session_id as string | null) ?? undefined,
      provider: (row.provider as AgentEvent["provider"]) ?? undefined,
      type: row.type as AgentEvent["type"],
      title: (row.title as string | null) ?? undefined,
      message: (row.message as string | null) ?? undefined,
      data: parseJson<Record<string, unknown> | undefined>(row.data, undefined),
      ts: String(row.ts),
    };
  }

  private mapNotification(row: Record<string, unknown>): Notification {
    return {
      id: String(row.id),
      type: row.type as Notification["type"],
      title: String(row.title),
      body: (row.body as string | null) ?? undefined,
      sessionId: (row.session_id as string | null) ?? undefined,
      agentId: (row.agent_id as string | null) ?? undefined,
      ts: String(row.ts),
      read: Number(row.read) === 1,
    };
  }

  private mapCommand(row: Record<string, unknown>): Command {
    return {
      id: String(row.id),
      sessionId: String(row.session_id),
      agentId: String(row.agent_id),
      type: row.type as Command["type"],
      payload: parseJson<Record<string, unknown> | undefined>(row.payload, undefined),
      status: row.status as Command["status"],
      result: (row.result as string | null) ?? undefined,
      error: (row.error as string | null) ?? undefined,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }
}

interface SessionReportLike {
  sessionId: string;
  provider: SessionSummary["provider"];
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
  discoverer: SessionSummary["discoverer"];
  revision: number;
}

interface AgentEventLike {
  id: string;
  agentId: string;
  machineId?: string;
  sessionId?: string;
  provider?: SessionSummary["provider"];
  type: AgentEvent["type"];
  title?: string;
  message?: string;
  data?: Record<string, unknown>;
  ts: string;
}

interface AllowanceReport {
  provider: SessionSummary["provider"];
  label: string;
  usedPercent?: number;
  remainingPercent?: number;
  resetsAt?: string;
  windowLabel?: string;
  confidence: Confidence;
  source?: string;
}

function usageTotal(u?: TokenUsage): number | undefined {
  if (!u) return undefined;
  if (typeof u.totalTokens === "number") return u.totalTokens;
  const sum =
    (u.inputTokens ?? 0) +
    (u.outputTokens ?? 0) +
    (u.cacheReadTokens ?? 0) +
    (u.cacheWriteTokens ?? 0);
  return sum > 0 ? sum : undefined;
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function attentionFor(state: SessionState): string[] {
  switch (state) {
    case "error":
      return ["error"];
    case "waiting":
      return ["waiting_input"];
    default:
      return [];
  }
}

/** The subset of session fields that counts as a meaningful change. */
interface CanonicalSession {
  state: string;
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
  thinking?: number;
  currentTask?: string;
  lastActivityAt?: string;
  turnCount?: number;
  title?: string;
  model?: string;
}

function canonicalFromReport(r: SessionReportLike): CanonicalSession {
  return {
    state: r.state,
    input: r.usage?.inputTokens,
    output: r.usage?.outputTokens,
    cacheRead: r.usage?.cacheReadTokens,
    cacheWrite: r.usage?.cacheWriteTokens,
    thinking: r.usage?.thinkingTokens,
    currentTask: r.currentTask,
    lastActivityAt: r.lastActivityAt,
    turnCount: r.turnCount,
    title: r.title,
    model: r.model,
  };
}

function canonicalFromRow(row: Record<string, unknown>): CanonicalSession {
  const u = parseJson<TokenUsage | undefined>(row.usage, undefined);
  return {
    state: String(row.state),
    input: u?.inputTokens,
    output: u?.outputTokens,
    cacheRead: u?.cacheReadTokens,
    cacheWrite: u?.cacheWriteTokens,
    thinking: u?.thinkingTokens,
    currentTask: (row.current_task as string | null) ?? undefined,
    lastActivityAt: (row.last_activity_at as string | null) ?? undefined,
    turnCount: (row.turn_count as number | null) ?? undefined,
    title: (row.title as string | null) ?? undefined,
    model: (row.model as string | null) ?? undefined,
  };
}

function hashSessionFields(c: CanonicalSession): string {
  return simpleHash(
    JSON.stringify([
      c.state,
      c.input ?? null,
      c.output ?? null,
      c.cacheRead ?? null,
      c.cacheWrite ?? null,
      c.thinking ?? null,
      c.currentTask ?? null,
      c.lastActivityAt ?? null,
      c.turnCount ?? null,
      c.title ?? null,
      c.model ?? null,
    ]),
  );
}

function machineIdFrom(reg: AgentRegister): string {
  const key = `${reg.machine.hostname ?? ""}|${reg.machine.name}|${reg.machine.platform}`;
  return `machine-${simpleHash(key)}`;
}

function simpleHash(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i++) {
    h = ((h << 5) + h + input.charCodeAt(i)) >>> 0;
  }
  return h.toString(36);
}