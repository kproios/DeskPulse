import { NAV_ITEMS, type View } from "../nav";
import { Icon } from "../icons";
import { usePulse } from "../store";

export function BottomNav({
  view,
  onNavigate,
}: {
  view: View;
  onNavigate: (view: View) => void;
}) {
  const { snapshot } = usePulse();
  const attention =
    snapshot?.sessions.filter((s) => s.state === "error" || s.state === "waiting").length ?? 0;

  return (
    <nav className="bottom-nav">
      {NAV_ITEMS.map((item) => (
        <button
          key={item.id}
          className={`nav-item ${view === item.id ? "active" : ""}`}
          onClick={() => onNavigate(item.id)}
        >
          <Icon name={item.icon} />
          {item.label}
          {item.id === "sessions" && attention > 0 ? (
            <span className="nav-badge">{attention > 9 ? "9+" : attention}</span>
          ) : null}
        </button>
      ))}
    </nav>
  );
}