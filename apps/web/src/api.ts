/**
 * Typed client for the DeskPulse hub API. All requests are same-origin and use
 * the session cookie established by /api/login.
 */

import type {
  Command,
  CommandType,
  HubSnapshot,
  Notification,
  SessionSummary,
  UsageSummary,
  AgentEvent,
} from "@deskpulse/protocol";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: "same-origin",
      headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
      ...init,
    });
  } catch (error) {
    throw new ApiError(0, error instanceof Error ? error.message : "network error");
  }
  if (res.status === 204) return undefined as T;
  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // keep statusText
    }
    throw new ApiError(res.status, message);
  }
  return (await res.json()) as T;
}

export interface SessionDetail {
  session: SessionSummary;
  events: AgentEvent[];
}

export interface TimelineResponse {
  events: AgentEvent[];
}

export const api = {
  login: (password: string) =>
    request<{ ok: true }>("/api/login", { method: "POST", body: JSON.stringify({ password }) }),

  logout: () => request<{ ok: true }>("/api/logout", { method: "POST" }),

  state: () => request<HubSnapshot>("/api/state"),

  usage: () => request<UsageSummary>("/api/usage"),

  timeline: (opts: { sessionId?: string; since?: string; limit?: number } = {}) => {
    const params = new URLSearchParams();
    if (opts.sessionId) params.set("sessionId", opts.sessionId);
    if (opts.since) params.set("since", opts.since);
    if (opts.limit) params.set("limit", String(opts.limit));
    const qs = params.toString();
    return request<TimelineResponse>(`/api/timeline${qs ? `?${qs}` : ""}`);
  },

  session: (id: string) => request<SessionDetail>(`/api/sessions/${encodeURIComponent(id)}`),

  markSeen: (id: string) =>
    request<{ ok: true }>(`/api/sessions/${encodeURIComponent(id)}/seen`, { method: "POST" }),

  sendCommand: (id: string, type: CommandType, payload?: Record<string, unknown>) =>
    request<{ command: Command }>(`/api/sessions/${encodeURIComponent(id)}/commands`, {
      method: "POST",
      body: JSON.stringify({ type, payload }),
    }),

  markChecked: () => request<{ ok: true; previousLastCheckedAt: string | null }>("/api/checked", {
    method: "POST",
  }),

  notifications: () => request<Notification[]>("/api/notifications"),

  markNotificationsRead: () => request<{ ok: true }>("/api/notifications/read", { method: "POST" }),

  pushPublicKey: () => request<{ publicKey: string }>("/api/push/publicKey"),

  pushSubscribe: (subscription: PushSubscriptionPayload) =>
    request<{ ok: true }>("/api/push/subscribe", {
      method: "POST",
      body: JSON.stringify(subscription),
    }),

  pushUnsubscribe: (endpoint: string) =>
    request<{ ok: true }>("/api/push/subscribe", {
      method: "DELETE",
      body: JSON.stringify({ endpoint }),
    }),
};

/** The subscription shape the hub stores. */
export interface PushSubscriptionPayload {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    auth: string;
    p256dh: string;
  };
}

/** Convert a browser PushSubscription into the payload shape the hub expects. */
export function toSubscriptionPayload(sub: PushSubscription): PushSubscriptionPayload {
  const json = sub.toJSON() as {
    endpoint: string;
    expirationTime?: number | null;
    keys?: { auth?: string; p256dh?: string };
  };
  return {
    endpoint: json.endpoint,
    expirationTime: json.expirationTime ?? null,
    keys: { auth: json.keys?.auth ?? "", p256dh: json.keys?.p256dh ?? "" },
  };
}