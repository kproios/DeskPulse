/**
 * Real-time fan-out to connected web clients over a WebSocket.
 *
 * The hub pushes a full snapshot on connect, then compact deltas as agents
 * report changes. Clients may ping, mark a check-in, or mark a session seen.
 */

import type { IncomingMessage } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import type {
  WebServerMessage,
  WebClientMessage,
  HubDelta,
} from "@deskpulse/protocol";
import type { AuthService } from "./auth.js";
import type { Store } from "./store.js";

function cookieFrom(req: IncomingMessage, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

export class WsHub {
  private readonly wss: WebSocketServer;
  private readonly clients = new Set<WebSocket>();

  constructor(
    server: import("node:http").Server,
    private readonly store: Store,
    private readonly auth: AuthService,
  ) {
    this.wss = new WebSocketServer({ noServer: true });
    server.on("upgrade", (req, socket, head) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname !== "/ws") {
        socket.destroy();
        return;
      }
      const token = cookieFrom(req, this.auth.cookieName);
      const authorized = this.auth.verifyToken(token);
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss.emit("connection", ws, req, authorized);
      });
    });

    this.wss.on("connection", (ws: WebSocket, req: IncomingMessage, authorized: boolean) => {
      if (!authorized) {
        ws.send(JSON.stringify({ kind: "error", message: "unauthorized" } satisfies WebServerMessage));
        ws.close(4401, "unauthorized");
        return;
      }
      this.clients.add(ws);
      this.send(ws, { kind: "snapshot", snapshot: this.store.buildSnapshot() });

      ws.on("message", (raw: Buffer | string) => {
        let msg: WebClientMessage;
        try {
          msg = JSON.parse(raw.toString()) as WebClientMessage;
        } catch {
          return;
        }
        this.handleClientMessage(ws, msg);
      });

      ws.on("close", () => this.clients.delete(ws));
      ws.on("error", () => this.clients.delete(ws));
    });
  }

  private handleClientMessage(ws: WebSocket, msg: WebClientMessage): void {
    switch (msg.kind) {
      case "ping":
        this.send(ws, { kind: "pong", serverTime: new Date().toISOString() });
        break;
      case "markChecked": {
        this.store.markChecked();
        this.broadcast({
          kind: "delta",
          delta: {
            serverTime: new Date().toISOString(),
            unreadCount: this.store.unreadCount(),
          },
        });
        break;
      }
      case "markSessionSeen": {
        this.store.markSessionSeen(msg.sessionId);
        break;
      }
      default:
        break;
    }
  }

  private send(ws: WebSocket, msg: WebServerMessage): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  /** Send a message to every connected client. */
  broadcast(msg: WebServerMessage): void {
    for (const ws of this.clients) this.send(ws, msg);
  }

  /** Broadcast a partial update. */
  broadcastDelta(delta: HubDelta): void {
    this.broadcast({ kind: "delta", delta });
  }

  /** Broadcast a full snapshot (used after bulk changes). */
  broadcastSnapshot(): void {
    this.broadcast({ kind: "snapshot", snapshot: this.store.buildSnapshot() });
  }

  get clientCount(): number {
    return this.clients.size;
  }

  close(): void {
    for (const ws of this.clients) ws.close();
    this.wss.close();
  }
}