/**
 * Agent ingestion API. Agents authenticate with the bearer token issued at
 * registration. Each heartbeat may carry new session snapshots, timeline
 * events and allowance figures; the hub stores them, raises notifications for
 * meaningful state transitions and returns any commands queued for the agent.
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  COMMAND_STATUS,
  CONFIDENCE,
  DISCOVERERS,
  EVENT_TYPES,
  PROVIDERS,
  SESSION_STATES,
  type AgentEvent,
  type HubDelta,
  type Notification,
  type SessionState,
  type SessionSummary,
} from "@deskpulse/protocol";
import { hashAgentToken, newAgentToken } from "../auth.js";
import { emitNotification, type HubServices } from "../services.js";

const usageSchema = z.object({
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
  cacheReadTokens: z.number().optional(),
  cacheWriteTokens: z.number().optional(),
  thinkingTokens: z.number().optional(),
  totalTokens: z.number().optional(),
  requestCount: z.number().optional(),
  confidence: z.enum(CONFIDENCE),
  note: z.string().optional(),
});

const sessionReportSchema = z.object({
  sessionId: z.string().min(1),
  provider: z.enum(PROVIDERS),
  nativeId: z.string().optional(),
  title: z.string().optional(),
  projectName: z.string().optional(),
  cwd: z.string().optional(),
  gitBranch: z.string().optional(),
  model: z.string().optional(),
  state: z.enum(SESSION_STATES),
  stateConfidence: z.enum(CONFIDENCE),
  startedAt: z.string().optional(),
  lastActivityAt: z.string().optional(),
  currentTask: z.string().optional(),
  turnCount: z.number().optional(),
  usage: usageSchema.optional(),
  discoverer: z.enum(DISCOVERERS),
  revision: z.number(),
});

const eventSchema = z.object({
  eventId: z.string().min(1),
  sessionId: z.string().optional(),
  provider: z.enum(PROVIDERS).optional(),
  type: z.enum(EVENT_TYPES),
  title: z.string().optional(),
  message: z.string().optional(),
  data: z.record(z.unknown()).optional(),
  ts: z.string(),
});

const allowanceSchema = z.object({
  provider: z.enum(PROVIDERS),
  label: z.string(),
  usedPercent: z.number().optional(),
  remainingPercent: z.number().optional(),
  resetsAt: z.string().optional(),
  windowLabel: z.string().optional(),
  confidence: z.enum(CONFIDENCE),
  source: z.string().optional(),
});

const registerSchema = z.object({
  agentId: z.string().min(1),
  name: z.string().min(1),
  machine: z.object({
    name: z.string().min(1),
    platform: z.string().min(1),
    arch: z.string().optional(),
    hostname: z.string().optional(),
    addresses: z.array(z.string()).optional(),
  }),
  capabilities: z.array(z.enum(PROVIDERS)).optional(),
  version: z.string().optional(),
  protocolVersion: z.number().optional(),
});

const heartbeatSchema = z.object({
  agentId: z.string().min(1),
  serverTime: z.string().optional(),
  status: z.string().optional(),
  sessions: z.array(sessionReportSchema).optional(),
  endedSessionIds: z.array(z.string()).optional(),
  events: z.array(eventSchema).optional(),
  allowances: z.array(allowanceSchema).optional(),
});

const commandResultSchema = z.object({
  agentId: z.string().min(1),
  commandId: z.string().min(1),
  status: z.enum(COMMAND_STATUS),
  result: z.string().optional(),
  error: z.string().optional(),
});

/** Resolve the agent from its bearer token, or send a 401. */
function requireAgent(
  svc: HubServices,
  req: FastifyRequest,
  reply: FastifyReply,
): string | null {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : undefined;
  if (!token) {
    reply.code(401).send({ error: "missing agent token" });
    return null;
  }
  const agent = svc.store.getAgentByTokenHash(hashAgentToken(token));
  if (!agent) {
    reply.code(401).send({ error: "invalid agent token" });
    return null;
  }
  return agent.id;
}

function transitionNotifications(
  prev: SessionState | undefined,
  next: SessionState,
  session: Pick<SessionSummary, "title" | "projectName" | "provider">,
): Array<{ type: Notification["type"]; title: string; body?: string }> {
  if (!prev || prev === next) return [];
  const label = session.title || session.projectName || "session";
  const out: Array<{ type: Notification["type"]; title: string; body?: string }> = [];
  if (next === "error") {
    out.push({ type: "agent_error", title: `Error in ${label}`, body: "An agent reported an error." });
  }
  if (next === "completed" && (prev === "working" || prev === "waiting")) {
    out.push({ type: "agent_finished", title: `${label} finished`, body: "The agent completed its task." });
  }
  if (next === "waiting") {
    out.push({ type: "needs_input", title: `${label} needs you`, body: "An agent is waiting for input or approval." });
  }
  return out;
}

export function registerIngestRoutes(app: FastifyInstance, svc: HubServices): void {
  app.post("/api/ingest/register", async (req, reply) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid register payload", details: parsed.error.flatten() });
    }
    const reg = parsed.data;
    const token = newAgentToken();
    const { created } = svc.store.upsertAgent(
      {
        agentId: reg.agentId,
        name: reg.name,
        machine: reg.machine,
        capabilities: reg.capabilities ?? [],
        version: reg.version,
        protocolVersion: reg.protocolVersion ?? 1,
      },
      hashAgentToken(token),
    );
    const pendingCommands = svc.store.listPendingCommands(reg.agentId);
    return { agentId: reg.agentId, token, created, pendingCommands };
  });

  app.post("/api/ingest/heartbeat", async (req, reply) => {
    const agentId = requireAgent(svc, req, reply);
    if (!agentId) return;
    const parsed = heartbeatSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid heartbeat payload", details: parsed.error.flatten() });
    }
    const hb = parsed.data;
    const agent = svc.store.getAgentById(agentId);
    const machineId = agent?.machineId ?? "";

    const delta: HubDelta = { serverTime: new Date().toISOString() };
    const changedSessions: SessionSummary[] = [];
    const newEvents: AgentEvent[] = [];
    const newNotifications: Notification[] = [];

    // Sessions
    for (const report of hb.sessions ?? []) {
      const prev = svc.store.getSession(report.sessionId);
      const prevState = prev?.state;
      const result = svc.store.upsertSession(
        { ...report, sessionId: report.sessionId },
        agentId,
        machineId,
      );
      const stored = svc.store.getSession(report.sessionId);
      if (stored && (result.created || result.changed)) changedSessions.push(stored);

      for (const n of transitionNotifications(prevState, report.state, stored ?? report)) {
        const notification = emitNotification(svc, {
          type: n.type,
          title: n.title,
          body: n.body,
          sessionId: report.sessionId,
          agentId,
        });
        newNotifications.push(notification);
      }
    }

    // Ended sessions
    for (const id of hb.endedSessionIds ?? []) {
      svc.store.endSession(id);
    }

    // Events
    for (const e of hb.events ?? []) {
      const inserted = svc.store.appendEvent({
        id: e.eventId,
        agentId,
        machineId,
        sessionId: e.sessionId,
        provider: e.provider,
        type: e.type,
        title: e.title,
        message: e.message,
        data: e.data,
        ts: e.ts,
      });
      if (inserted) {
        const stored = svc.store.listEvents({ sessionId: e.sessionId, limit: 1 });
        newEvents.push(
          stored[0] ?? {
            id: e.eventId,
            agentId,
            machineId,
            sessionId: e.sessionId,
            provider: e.provider,
            type: e.type,
            title: e.title,
            message: e.message,
            data: e.data,
            ts: e.ts,
          },
        );
      }
    }

    // Allowances
    for (const a of hb.allowances ?? []) {
      svc.store.upsertAllowance(a);
    }

    svc.store.touchAgent(agentId, true);

    if (changedSessions.length) delta.sessions = changedSessions;
    if (newEvents.length) delta.events = newEvents;
    if (newNotifications.length) {
      delta.notifications = newNotifications;
      delta.unreadCount = svc.store.unreadCount();
    }
    delta.statusCounts = undefined;

    // Only broadcast if something meaningful changed.
    if (delta.sessions || delta.events || delta.notifications) {
      svc.ws.broadcastDelta(delta);
    }

    const commands = svc.store.listPendingCommands(agentId);
    return { serverTime: new Date().toISOString(), commands };
  });

  app.post("/api/ingest/command-result", async (req, reply) => {
    const agentId = requireAgent(svc, req, reply);
    if (!agentId) return;
    const parsed = commandResultSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid command result payload" });
    }
    const cr = parsed.data;
    const command = svc.store.getCommand(cr.commandId);
    if (!command || command.agentId !== agentId) {
      return reply.code(404).send({ error: "command not found" });
    }
    svc.store.updateCommand(cr.commandId, cr.status, cr.result, cr.error);
    if (cr.status === "failed") {
      emitNotification(svc, {
        type: "command_result",
        title: "Command failed",
        body: cr.error ?? "A remote command could not be completed.",
        sessionId: command.sessionId,
        agentId,
      });
    }
    return { ok: true };
  });
}