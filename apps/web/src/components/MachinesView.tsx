import { usePulse } from "../store";
import { EmptyState, formatRelativeTime } from "../ui";
import { Icon, type IconName } from "../icons";

function platformIcon(platform: string): IconName {
  if (platform === "linux") return "server";
  return "monitor";
}

export function MachinesView() {
  const { snapshot } = usePulse();
  if (!snapshot) return null;
  const { machines, agents, sessions } = snapshot;
  const online = machines.filter((m) => m.online).length;

  return (
    <div className="view">
      <div>
        <h1 className="view-title">Devices</h1>
        <p className="view-subtitle">
          {online} of {machines.length} machines online
        </p>
      </div>

      {machines.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="server"
            title="No machines yet"
            sub="Run a DeskPulse agent on a computer to bring it online."
          />
        </div>
      ) : (
        machines.map((m) => {
          const machineAgents = agents.filter((a) => a.machineId === m.id);
          const machineSessions = sessions.filter((s) => s.machineId === m.id);
          const active = machineSessions.filter(
            (s) => s.state === "working" || s.state === "waiting",
          ).length;
          const errors = machineSessions.filter((s) => s.state === "error").length;

          return (
            <div className="machine-card" key={m.id}>
              <span className="machine-icon">
                <Icon name={platformIcon(m.platform)} />
              </span>
              <div className="machine-body">
                <div className="machine-name">{m.name}</div>
                <div className="machine-sub">
                  {m.platformLabel}
                  {m.arch ? ` · ${m.arch}` : ""} ·{" "}
                  {m.online ? "online" : "offline"}
                  {m.lastSeenAt ? ` · ${formatRelativeTime(m.lastSeenAt)}` : ""}
                </div>
                <div className="machine-sub">
                  {machineAgents.length} agent{machineAgents.length === 1 ? "" : "s"} ·{" "}
                  {machineSessions.length} sessions · {active} active
                  {errors > 0 ? ` · ${errors} error${errors === 1 ? "" : "s"}` : ""}
                </div>
                {m.addresses && m.addresses.length > 0 ? (
                  <div className="tiny faint mono truncate">{m.addresses.join(" · ")}</div>
                ) : null}
              </div>
              <span className={`pill ${m.online ? "working" : "idle"}`}>
                <span className="dot" />
                {m.online ? "Online" : "Offline"}
              </span>
            </div>
          );
        })
      )}

      {agents.length > 0 ? (
        <section className="card">
          <div className="section-head">
            <span className="section-title">Agents</span>
          </div>
          {agents.map((a) => (
            <div className="stat-row" key={a.id}>
              <span className="k">
                {a.name}
                <div className="tiny faint">
                  {a.capabilities.join(", ")}
                  {a.version ? ` · v${a.version}` : ""}
                </div>
              </span>
              <span className="v">
                {a.status}
                {typeof a.sessionCount === "number" ? ` · ${a.sessionCount}` : ""}
              </span>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}