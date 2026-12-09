/**
 * Builds the DeskPulse hub: database, services, HTTP routes, WebSocket and
 * static hosting for the compiled web app.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import { AuthService } from "./auth.js";
import { openDatabase } from "./db.js";
import { PushService } from "./push.js";
import { registerApiRoutes } from "./routes/api.js";
import { registerIngestRoutes } from "./routes/ingest.js";
import type { HubConfig } from "./config.js";
import type { HubServices } from "./services.js";
import { Store } from "./store.js";
import { WsHub } from "./ws.js";

const PUBLIC_API_PATHS = new Set([
  "/api/login",
  "/api/health",
  "/api/session",
  "/api/push/publicKey",
]);

/** Locate the compiled web app relative to this module. */
function defaultWebDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "../../web/dist");
}

export interface Hub {
  app: FastifyInstance;
  services: HubServices;
  close: () => Promise<void>;
}

export async function createHub(config: HubConfig): Promise<Hub> {
  const db = openDatabase(config.dbPath);
  const store = new Store(db, config);

  // Resolve a persistent signing secret.
  let secret = config.secret;
  if (!secret) {
    secret = store.getMeta("signingSecret") ?? "";
  }
  if (!secret) {
    const { generateSecret } = await import("./config.js");
    secret = generateSecret();
    store.setMeta("signingSecret", secret);
  }

  const auth = new AuthService(secret, config.password, config.tokenTtlMs);
  const push = new PushService(store, config.vapid.subject, config.vapid.publicKey, config.vapid.privateKey);
  push.ensureKeys();

  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL ?? "info",
      transport: undefined,
    },
    bodyLimit: 8 * 1024 * 1024,
  });

  // Authentication for the web API. Agent ingestion and public paths opt out.
  app.addHook("preHandler", async (req, reply) => {
    const path = (req.url ?? "/").split("?")[0];
    if (!path.startsWith("/api/")) return;
    if (PUBLIC_API_PATHS.has(path)) return;
    if (path.startsWith("/api/ingest/")) return;
    const token = auth.tokenFromRequest(req);
    if (!auth.verifyToken(token)) {
      await reply.code(401).send({ error: "not authenticated" });
    }
  });

  const services: HubServices = { store, auth, push, ws: undefined as unknown as WsHub, config };

  registerIngestRoutes(app, services);
  registerApiRoutes(app, services);

  // Static hosting for the compiled PWA.
  const webDirResolved = process.env.DESKPULSE_WEB_DIR
    ? resolve(process.env.DESKPULSE_WEB_DIR)
    : defaultWebDir();
  let indexHtml: string | null = null;
  if (existsSync(webDirResolved)) {
    await app.register(fastifyStatic, {
      root: webDirResolved,
      prefix: "/",
      index: ["index.html"],
    });
    const indexPath = resolve(webDirResolved, "index.html");
    if (existsSync(indexPath)) indexHtml = readFileSync(indexPath, "utf8");
  }

  // SPA fallback: any non-API GET that does not match a file returns index.html.
  app.setNotFoundHandler(async (req, reply) => {
    const path = (req.url ?? "/").split("?")[0];
    const isGet = (req.method ?? "").toUpperCase() === "GET";
    if (isGet && !path.startsWith("/api/") && indexHtml) {
      return reply.type("text/html").send(indexHtml);
    }
    return reply.code(404).send({ error: "not found", path });
  });

  // The WebSocket shares the hub's HTTP server. Boot the app so the underlying
  // server exists, then attach the upgrade handler before it starts listening.
  await app.ready();
  const server = app.server;
  const ws = new WsHub(server, store, auth);
  services.ws = ws;

  return {
    app,
    services,
    close: async () => {
      ws.close();
      await app.close();
      db.close();
    },
  };
}