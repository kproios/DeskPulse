/**
 * Shared service container passed to route handlers, plus a small helper that
 * records a notification, fans it out to live clients and queues a Web Push.
 */

import type { Notification, NotificationType } from "@deskpulse/protocol";
import type { AuthService } from "./auth.js";
import type { HubConfig } from "./config.js";
import type { PushService } from "./push.js";
import type { Store } from "./store.js";
import type { WsHub } from "./ws.js";

export interface HubServices {
  store: Store;
  auth: AuthService;
  push: PushService;
  ws: WsHub;
  config: HubConfig;
}

export interface NotificationInput {
  type: NotificationType;
  title: string;
  body?: string;
  sessionId?: string;
  agentId?: string;
}

/** Persist a notification, broadcast it and (best-effort) send a Web Push. */
export function emitNotification(svc: HubServices, input: NotificationInput): Notification {
  const notification = svc.store.addNotification(input);
  svc.ws.broadcastDelta({
    serverTime: new Date().toISOString(),
    notifications: [notification],
    unreadCount: svc.store.unreadCount(),
  });
  // Web Push is best-effort; never let it block the request path.
  void svc.push.notify(notification).catch(() => undefined);
  return notification;
}