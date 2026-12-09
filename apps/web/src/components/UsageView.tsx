import { usePulse } from "../store";
import {
  ConfidenceBadge,
  EmptyState,
  Meter,
  ProviderChip,
  Sparkline,
  formatDateTime,
  formatMoney,
  formatTokens,
} from "../ui";

function StatRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="stat-row">
      <span className="k">{k}</span>
      <span className="v">{v}</span>
    </div>
  );
}

export function UsageView() {
  const { snapshot } = usePulse();
  if (!snapshot) return null;
  const usage = snapshot.usage;
  const t = usage.totals;
  const hasUsage = (t.totalTokens ?? 0) > 0 || (t.requestCount ?? 0) > 0;

  return (
    <div className="view">
      <div>
        <h1 className="view-title">Usage</h1>
        <p className="view-subtitle">Measured from agent transcripts and APIs</p>
      </div>

      <section className="card">
        <div className="big-stat">
          <span className="value">{formatTokens(t.totalTokens)}</span>
          <span
            className="label"
            style={{ display: "inline-flex", gap: 8, alignItems: "center" }}
          >
            total tokens <ConfidenceBadge confidence={t.confidence} />
          </span>
        </div>

        {hasUsage ? (
          <div style={{ marginTop: 14 }}>
            <StatRow k="Input tokens" v={formatTokens(t.inputTokens)} />
            <StatRow k="Output tokens" v={formatTokens(t.outputTokens)} />
            <StatRow k="Cache read tokens" v={formatTokens(t.cacheReadTokens)} />
            <StatRow k="Cache write tokens" v={formatTokens(t.cacheWriteTokens)} />
            {t.thinkingTokens ? <StatRow k="Thinking tokens" v={formatTokens(t.thinkingTokens)} /> : null}
            {t.requestCount ? <StatRow k="Model requests" v={String(t.requestCount)} /> : null}
            {usage.cost?.totalUsd !== undefined ? (
              <StatRow
                k="Estimated cost"
                v={`${formatMoney(usage.cost.totalUsd)} (est.)`}
              />
            ) : null}
          </div>
        ) : (
          <div className="tiny faint" style={{ marginTop: 10 }}>
            No usage has been measured yet. DeskPulse only reports tokens it can read from
            transcripts — it never invents numbers.
          </div>
        )}

        {usage.cost && usage.cost.totalUsd !== undefined ? (
          <div className="tiny faint" style={{ marginTop: 8 }}>
            {usage.cost.note}
          </div>
        ) : null}
      </section>

      {usage.allowances.length > 0 ? (
        <section className="card">
          <div className="section-head">
            <span className="section-title">Allowances & limits</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {usage.allowances.map((a, i) => (
              <div key={i}>
                <div className="stat-row" style={{ border: "none", padding: "0 0 6px" }}>
                  <span className="k" style={{ fontWeight: 600, color: "var(--text)" }}>
                    {a.label}
                  </span>
                  <span className="v">
                    {a.remainingPercent !== undefined
                      ? `${Math.round(a.remainingPercent)}% left`
                      : a.usedPercent !== undefined
                        ? `${Math.round(a.usedPercent)}% used`
                        : "—"}
                  </span>
                </div>
                {a.usedPercent !== undefined ? <Meter percent={a.usedPercent} /> : null}
                <div
                  className="tiny faint"
                  style={{ marginTop: 6, display: "flex", gap: 8, alignItems: "center" }}
                >
                  <ConfidenceBadge confidence={a.confidence} />
                  {a.resetsAt ? <span>Resets {formatDateTime(a.resetsAt)}</span> : null}
                  {a.windowLabel ? <span>· {a.windowLabel}</span> : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {usage.daily.length > 0 ? (
        <section className="card">
          <div className="section-head">
            <span className="section-title">Tracked usage trend</span>
          </div>
          <Sparkline data={usage.daily} />
          <div className="tiny faint" style={{ marginTop: 8 }}>
            Daily token deltas observed while DeskPulse was running.
          </div>
        </section>
      ) : null}

      {usage.byModel.length > 0 ? (
        <section className="card">
          <div className="section-head">
            <span className="section-title">By model</span>
          </div>
          {usage.byModel.map((m, i) => (
            <div className="model-row" key={i}>
              <ProviderChip provider={m.provider} />
              <span className="m-name truncate">{m.model}</span>
              <span className="m-tokens">
                {formatTokens(m.totals.totalTokens)} · {m.sessions} ses
              </span>
            </div>
          ))}
        </section>
      ) : null}

      {usage.byProvider.length > 0 ? (
        <section className="card">
          <div className="section-head">
            <span className="section-title">By provider</span>
          </div>
          {usage.byProvider.map((p, i) => (
            <StatRow key={i} k={p.provider} v={formatTokens(p.totals.totalTokens)} />
          ))}
        </section>
      ) : null}

      {!hasUsage && usage.allowances.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="chart"
            title="Nothing measured yet"
            sub="Usage appears once agents report sessions with token data."
          />
        </div>
      ) : null}
    </div>
  );
}