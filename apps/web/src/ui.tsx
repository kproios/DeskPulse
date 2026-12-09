/**
 * Shared UI primitives: number/time formatters plus the small components
 * (status pills, confidence badges, provider chips, meters, empty states)
 * reused across every view.
 */

import {
  CONFIDENCE_LABELS,
  PROVIDER_LABELS,
  SESSION_STATE_LABELS,
  type Confidence,
  type Provider,
  type SessionState,
} from "@deskpulse/protocol";
import { Icon, type IconName } from "./icons";

// --- Formatters ------------------------------------------------------------

export function formatTokens(n: number | undefined): string {
  if (n === undefined || n === null) return "—";
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${(n / 1e9).toFixed(abs >= 1e10 ? 1 : 2)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(abs >= 1e7 ? 1 : 2)}M`;
  if (abs >= 1e3) return `${(n / 1e3).toFixed(abs >= 1e4 ? 1 : 2)}K`;
  return String(Math.round(n));
}

export function formatMoney(n: number | undefined): string {
  if (n === undefined || n === null) return "—";
  if (n === 0) return "$0.00";
  if (n < 0.01) return `<$0.01`;
  return `$${n.toFixed(2)}`;
}

export function formatRelativeTime(iso: string | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diff = Date.now() - then;
  const sec = Math.round(diff / 1000);
  if (sec < 5) return "just now";
  if (sec < 60) return `${sec}s ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.round(hr / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function formatDateTime(iso: string | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatClock(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

// --- Status pill ------------------------------------------------------------

const STATE_ICONS: Record<SessionState, IconName> = {
  working: "pulse",
  waiting: "clock",
  error: "alert",
  idle: "pause",
  completed: "checkCircle",
  unknown: "info",
};

export function StatusPill({ state }: { state: SessionState }) {
  return (
    <span className={`pill ${state}`}>
      <span className="dot" />
      {SESSION_STATE_LABELS[state]}
    </span>
  );
}

export function StateIcon({ state }: { state: SessionState }) {
  return <Icon name={STATE_ICONS[state]} size={16} />;
}

// --- Confidence badge -------------------------------------------------------

export function ConfidenceBadge({ confidence }: { confidence: Confidence }) {
  return (
    <span className={`confidence ${confidence}`} title={`Data confidence: ${confidence}`}>
      {CONFIDENCE_LABELS[confidence]}
    </span>
  );
}

// --- Provider chip ----------------------------------------------------------

const PROVIDER_GLYPH: Record<Provider, string> = {
  "claude-code": "C",
  codex: "X",
  ollama: "O",
  generic: "A",
};

export function ProviderChip({ provider }: { provider: Provider }) {
  return (
    <span className={`provider-chip ${provider}`} title={PROVIDER_LABELS[provider]}>
      {PROVIDER_GLYPH[provider]}
    </span>
  );
}

export function providerLabel(provider: Provider): string {
  return PROVIDER_LABELS[provider];
}

// --- Empty state ------------------------------------------------------------

export function EmptyState({
  icon = "info",
  title,
  sub,
}: {
  icon?: IconName;
  title: string;
  sub?: string;
}) {
  return (
    <div className="empty">
      <div>
        <Icon name={icon} size={34} />
      </div>
      <div>{title}</div>
      {sub ? <div className="tiny" style={{ marginTop: 4 }}>{sub}</div> : null}
    </div>
  );
}

// --- Meter ------------------------------------------------------------------

export function Meter({ percent }: { percent: number }) {
  const tone = percent >= 90 ? "crit" : percent >= 70 ? "warn" : "";
  return (
    <div className="meter">
      <div
        className={`meter-fill ${tone}`}
        style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
      />
    </div>
  );
}

// --- Sparkline --------------------------------------------------------------

export function Sparkline({ data }: { data: Array<{ date: string; totalTokens?: number }> }) {
  const values = data.map((d) => d.totalTokens ?? 0);
  const max = Math.max(1, ...values);
  return (
    <div className="sparkline" aria-hidden="true">
      {data.map((d, i) => (
        <div
          key={d.date}
          className="spark-bar"
          style={{ height: `${Math.max(3, ((values[i] ?? 0) / max) * 100)}%` }}
          title={`${d.date}: ${formatTokens(values[i])} tokens`}
        />
      ))}
    </div>
  );
}