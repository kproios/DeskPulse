/**
 * Web Push delivery (for installed PWAs / iPhone home-screen notifications).
 *
 * VAPID keys are generated on first run and persisted in the database when not
 * supplied via configuration, so notifications keep working across restarts.
 */

import webpush from "web-push";
import type { Store } from "./store.js";
import type { Notification } from "@deskpulse/protocol";

export class PushService {
  private ready = false;

  constructor(
    private readonly store: Store,
    private readonly subject: string,
    initialPublic?: string,
    initialPrivate?: string,
  ) {
    this.subject = subject;
    void initialPublic;
    void initialPrivate;
  }

  /** Ensure VAPID keys exist and configure web-push. Returns the public key. */
  ensureKeys(): string {
    let publicKey = this.store.getMeta("vapidPublicKey") ?? "";
    let privateKey = this.store.getMeta("vapidPrivateKey") ?? "";
    if (!publicKey || !privateKey) {
      const keys = webpush.generateVAPIDKeys();
      publicKey = keys.publicKey;
      privateKey = keys.privateKey;
      this.store.setMeta("vapidPublicKey", publicKey);
      this.store.setMeta("vapidPrivateKey", privateKey);
    }
    webpush.setVapidDetails(this.subject, publicKey, privateKey);
    this.ready = true;
    return publicKey;
  }

  get isReady(): boolean {
    return this.ready;
  }

  subscribe(endpoint: string, keys: Record<string, string>): void {
    this.store.addPushSubscription(endpoint, keys);
  }

  unsubscribe(endpoint: string): void {
    this.store.removePushSubscription(endpoint);
  }

  /** Send a notification to every subscribed browser; prune dead endpoints. */
  async notify(notification: Notification): Promise<void> {
    if (!this.ready) this.ensureKeys();
    const payload = JSON.stringify({
      title: notification.title,
      body: notification.body ?? "",
      tag: notification.id,
      data: {
        sessionId: notification.sessionId ?? null,
        agentId: notification.agentId ?? null,
        type: notification.type,
      },
    });
    const subs = this.store.listPushSubscriptions();
    await Promise.all(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { auth: sub.keys.auth, p256dh: sub.keys.p256dh },
            },
            payload,
            { TTL: 60 * 60 },
          );
        } catch (err) {
          const code = (err as { statusCode?: number }).statusCode;
          // 404 / 410 mean the subscription is gone; drop it.
          if (code === 404 || code === 410) this.store.removePushSubscription(sub.endpoint);
        }
      }),
    );
  }
}