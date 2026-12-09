import { useMemo, useState } from "react";
import { PROVIDERS, PROVIDER_LABELS, type Provider } from "@deskpulse/protocol";
import { usePulse } from "../store";
import { SessionCard } from "./SessionCard";
import { EmptyState } from "../ui";

const STATE_FILTERS: Array<{ id: string; label: string }> = [
  { id: "all", label: "All" },
  { id: "working", label: "Working" },
  { id: "waiting", label: "Waiting" },
  { id: "error", label: "Errors" },
  { id: "completed", label: "Completed" },
  { id: "idle", label: "Idle" },
];

export function SessionsView({
  onOpenSession,
}: {
  onOpenSession: (sessionId: string) => void;
}) {
  const { snapshot } = usePulse();
  const [stateFilter, setStateFilter] = useState("all");
  const [providerFilter, setProviderFilter] = useState<string>("all");
  const [query, setQuery] = useState("");

  const machineById = useMemo(
    () => new Map((snapshot?.machines ?? []).map((m) => [m.id, m])),
    [snapshot?.machines],
  );

  const sessions = useMemo(() => {
    let list = snapshot?.sessions ?? [];
    if (stateFilter !== "all") list = list.filter((s) => s.state === stateFilter);
    if (providerFilter !== "all") list = list.filter((s) => s.provider === providerFilter);
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      list = list.filter((s) =>
        [s.title, s.projectName, s.currentTask, s.model, s.cwd]
          .filter(Boolean)
          .some((field) => String(field).toLowerCase().includes(q)),
      );
    }
    return list;
  }, [snapshot?.sessions, stateFilter, providerFilter, query]);

  if (!snapshot) return null;

  const usedProviders = PROVIDERS.filter((p) =>
    snapshot.sessions.some((s) => s.provider === (p as Provider)),
  );

  return (
    <div className="view">
      <div>
        <h1 className="view-title">Sessions</h1>
        <p className="view-subtitle">
          {sessions.length} of {snapshot.sessions.length} sessions
        </p>
      </div>

      <input
        className="input"
        placeholder="Search title, project, task…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      <div className="filter-bar">
        {STATE_FILTERS.map((f) => (
          <button
            key={f.id}
            className={`chip ${stateFilter === f.id ? "active" : ""}`}
            onClick={() => setStateFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {usedProviders.length > 1 ? (
        <div className="filter-bar">
          <button
            className={`chip ${providerFilter === "all" ? "active" : ""}`}
            onClick={() => setProviderFilter("all")}
          >
            All providers
          </button>
          {usedProviders.map((p) => (
            <button
              key={p}
              className={`chip ${providerFilter === p ? "active" : ""}`}
              onClick={() => setProviderFilter(p)}
            >
              {PROVIDER_LABELS[p]}
            </button>
          ))}
        </div>
      ) : null}

      {sessions.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="list"
            title="No sessions match"
            sub="Try a different filter or search term."
          />
        </div>
      ) : (
        <div className="list">
          {sessions.map((s) => (
            <SessionCard
              key={s.id}
              session={s}
              machine={machineById.get(s.machineId)}
              onOpen={(session) => onOpenSession(session.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}