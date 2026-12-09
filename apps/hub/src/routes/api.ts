/**
 * Web app API: authentication, state, timeline, session detail, usage,
 * machines, notifications, remote commands and Web Push subscription.
 *
 * All routes except login/health/push-public-key require a valid session
 * cookie, enforced by the preHandler wired up in server.ts.
 */

import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { COMMAND_TYPES } from "@deskpulse/protocol";
import type { HubServices } from "../services.js";

const loginSchema = z.object({ password: z.string() });

const commandSchema = z.object({
  type: z.enum(COMMAND_TYPES),
  payload: z.record(z.unknown()).optional(),
});

const pushSubscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    auth: z.string(),
    p256dh: z.string(),
  }),
  expirationTime: z.number().nullable().optional(),
});

export function registerApiRoutes(app: FastifyInstance, svc: HubServices): void {
  // --- auth -----------------------------------------------------------------

  app.post("/api/login", async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "password required" });
    if (!svc.config.password) {
      return reply.code(503).send({ error: "DESKPULSE_PASSWORD is not configured on the server" });
    }
    if (!svc.auth.checkPassword(parsed.data.password)) {
      return reply.code(401).send({ error: "incorrect password" });
    }
    const token = svc.auth.createToken();
    reply.header(
      "set-cookie",
      svc.auth.cookieHeader(token, Math.floor(svc.config.tokenTtlMs / 1000)),
    );
    return { ok: true };
  });

  app.post("/api/logout", async (_req, reply) => {
    reply.header("set-cookie", svc.auth.clearCookieHeader());
    return { ok: true };
  });

  app.get("/api/session", async () => {
    return { passwordConfigured: Boolean(svc.config.password) };
  });

  app.get("/api/health", async () => ({ ok: true, name: "deskpulse", version: "0.1.0" }));

  // --- state ----------------------------------------------------------------

  app.get("/api/state", async () => svc.store.buildSnapshot());

  app.get("/api/usage", async () => svc.store.buildUsage());

  app.get("/api/machines", async () => svc.store.listMachines());

  app.get("/api/notifications", async () => svc.store.listNotifications(100));

  app.post("/api/notifications/read", async () => {
    svc.store.markAllNotificationsRead();
    svc.ws.broadcastDelta({
      serverTime: new Date().toISOString(),
      unreadCount: svc.store.unreadCount(),
    });
    return { ok: true };
  });

  app.post("/api/checked", async () => {
    const previous = svc.store.markChecked();
    return { ok: true, previousLastCheckedAt: previous };
  });

  // --- timeline -------------------------------------------------------------

  app.get<{ Querystring: { sessionId?: string; since?: string; limit?: string } }>(
    "/api/timeline",
    async (req) => {
      const limit = req.query.limit ? Number.parseInt(req.query.limit, 10) : 200;
      return {
        events: svc.store.listEvents({
          sessionId: req.query.sessionId,
          since: req.query.since,
          limit: Number.isFinite(limit) ? limit : 200,
        }),
      };
    },
  );

  // --- sessions -------------------------------------------------------------

  app.get<{ Params: { id: string } }>("/api/sessions/:id", async (req, reply) => {
    const session = svc.store.getSession(req.params.id);
    if (!session) return reply.code(404).send({ error: "session not found" });
    return {
      session,
      events: svc.store.listEvents({ sessionId: session.id, limit: 500 }),
    };
  });

  app.post<{ Params: { id: string } }>("/api/sessions/:id/seen", async (req) => {
    svc.store.markSessionSeen(req.params.id);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>("/api/sessions/:id/commands", async (req, reply) => {
    const parsed = commandSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid command" });
    const session = svc.store.getSession(req.params.id);
    if (!session) return reply.code(404).send({ error: "session not found" });
    const command = svc.store.createCommand({
      sessionId: session.id,
      agentId: session.agentId,
      type: parsed.data.type,
      payload: parsed.data.payload,
      status: "queued",
    });
    return { command };
  });

  // --- web push -------------------------------------------------------------

  app.get("/api/push/publicKey", async () => ({ publicKey: svc.push.ensureKeys() }));

  app.post("/api/push/subscribe", async (req, reply) => {
    const parsed = pushSubscribeSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid subscription" });
    svc.push.subscribe(parsed.data.endpoint, {
      auth: parsed.data.keys.auth,
      p256dh: parsed.data.keys.p256dh,
    });
    return { ok: true };
  });

  app.delete<{ Body: { endpoint?: string } }>("/api/push/subscribe", async (req) => {
    if (req.body?.endpoint) svc.push.unsubscribe(req.body.endpoint);
    return { ok: true };
  });
}