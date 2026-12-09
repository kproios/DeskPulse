/**
 * Central client state: holds the hub snapshot, keeps it live over a WebSocket
 * (merging deltas), and exposes the actions the UI needs.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useRef,
  type ReactNode,
} from "react";
import type {
  AgentEvent,
  CommandType,
  HubDelta,
  HubSnapshot,
} from "@deskpulse/protocol";
import { api, ApiError } from "./api";

export type ConnectionStatus =
  | "initializing"
  | "unauthenticated"
  | "connected"
  | "error";

interface State {
  status: ConnectionStatus;
  snapshot: HubSnapshot | null;
  error: string | null;
}

type Action =
  | { type: "snapshot"; snapshot: HubSnapshot }
  | { type: "delta"; delta: HubDelta }
  | { type: "status"; status: ConnectionStatus; error?: string | null };

interface Identifiable {
  id: string;
}

function mergeById<T extends Identifiable>(existing: T[], incoming: T[]): T[] {
  const map = new Map(existing.map((item) => [item.id, item]));
  for (const item of incoming) map.set(item.id, item);
  return [...map.values()];
}

function mergeEvents(existing: AgentEvent[], incoming: AgentEvent[]): AgentEvent[] {
  const seen = new Set(existing.map((e) => e.id));
  const fresh = incoming.filter((e) => !seen.has(e.id));
  return [...fresh, ...existing].slice(0, 400);
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "status":
      return { ...state, status: action.status, error: action.error ?? null };
    case "snapshot":
      return { status: "connected", snapshot: action.snapshot, error: null };
    case "delta": {
      const current = state.snapshot;
      if (!current) return state;
      const d = action.delta;
      const next: HubSnapshot = { ...current, serverTime: d.serverTime };
      if (d.sessions) next.sessions = mergeById(current.sessions, d.sessions);
      if (d.events) next.recentEvents = mergeEvents(current.recentEvents, d.events);
      if (d.notifications) next.notifications = mergeById(current.notifications, d.notifications);
      if (d.agents) next.agents = mergeById(current.agents, d.agents);
      if (d.machines) next.machines = mergeById(current.machines, d.machines);
      if (d.usage) next.usage = d.usage;
      if (d.statusCounts) next.statusCounts = d.statusCounts;
      if (typeof d.unreadCount === "number") next.unreadCount = d.unreadCount;
      return { ...state, snapshot: next };
    }
    default:
      return state;
  }
}

export interface PulseActions {
  login: (password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  markChecked: () => void;
  markSeen: (sessionId: string) => void;
  sendCommand: (
    sessionId: string,
    type: CommandType,
    payload?: Record<string, unknown>,
  ) => Promise<void>;
}

export type PulseContextValue = State & PulseActions;

const PulseContext = createContext<PulseContextValue | null>(null);

export function PulseProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, {
    status: "initializing",
    snapshot: null,
    error: null,
  });
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intentionalCloseRef = useRef(false);
  const statusRef = useRef<ConnectionStatus>("initializing");
  statusRef.current = state.status;

  const openSocket = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data as string) as
          | { kind: "snapshot"; snapshot: HubSnapshot }
          | { kind: "delta"; delta: HubDelta }
          | { kind: "error"; message: string };
        if (message.kind === "snapshot") {
          dispatch({ type: "snapshot", snapshot: message.snapshot });
        } else if (message.kind === "delta") {
          dispatch({ type: "delta", delta: message.delta });
        } else if (message.kind === "error" && message.message === "unauthorized") {
          dispatch({ type: "status", status: "unauthenticated" });
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      wsRef.current = null;
      if (intentionalCloseRef.current) return;
      if (statusRef.current === "connected" || statusRef.current === "error") {
        if (reconnectRef.current) clearTimeout(reconnectRef.current);
        reconnectRef.current = setTimeout(() => openSocket(), 2500);
      }
    };

    ws.onerror = () => {
      // onclose will follow and handle reconnection.
    };
  }, []);

  const loadState = useCallback(async () => {
    try {
      const snapshot = await api.state();
      dispatch({ type: "snapshot", snapshot });
      openSocket();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        dispatch({ type: "status", status: "unauthenticated" });
      } else {
        dispatch({ type: "status", status: "error", error: describeError(error) });
      }
    }
  }, [openSocket]);

  useEffect(() => {
    void loadState();
    return () => {
      intentionalCloseRef.current = true;
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, [loadState]);

  const login = useCallback(
    async (password: string) => {
      await api.login(password);
      intentionalCloseRef.current = false;
      await loadState();
    },
    [loadState],
  );

  const logout = useCallback(async () => {
    intentionalCloseRef.current = true;
    if (reconnectRef.current) clearTimeout(reconnectRef.current);
    if (wsRef.current) wsRef.current.close();
    wsRef.current = null;
    await api.logout();
    dispatch({ type: "status", status: "unauthenticated" });
  }, []);

  const markChecked = useCallback(() => {
    void api.markChecked().catch(() => undefined);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ kind: "markChecked" }));
    }
  }, []);

  const markSeen = useCallback((sessionId: string) => {
    void api.markSeen(sessionId).catch(() => undefined);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ kind: "markSessionSeen", sessionId }));
    }
  }, []);

  const sendCommand = useCallback(
    async (sessionId: string, type: CommandType, payload?: Record<string, unknown>) => {
      await api.sendCommand(sessionId, type, payload);
    },
    [],
  );

  const value: PulseContextValue = {
    ...state,
    login,
    logout,
    refresh: loadState,
    markChecked,
    markSeen,
    sendCommand,
  };

  return <PulseContext.Provider value={value}>{children}</PulseContext.Provider>;
}

export function usePulse(): PulseContextValue {
  const ctx = useContext(PulseContext);
  if (!ctx) throw new Error("usePulse must be used within PulseProvider");
  return ctx;
}

function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return "Cannot reach the DeskPulse hub.";
    return error.message;
  }
  return error instanceof Error ? error.message : "Unexpected error";
}