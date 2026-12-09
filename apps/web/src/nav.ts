import type { IconName } from "./icons";

export type View = "home" | "sessions" | "timeline" | "usage" | "machines" | "settings";

export const NAV_ITEMS: Array<{ id: View; label: string; icon: IconName }> = [
  { id: "home", label: "Home", icon: "home" },
  { id: "sessions", label: "Sessions", icon: "list" },
  { id: "timeline", label: "Activity", icon: "activity" },
  { id: "usage", label: "Usage", icon: "chart" },
  { id: "machines", label: "Devices", icon: "server" },
];