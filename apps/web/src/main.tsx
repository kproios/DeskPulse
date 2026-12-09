import { createRoot } from "react-dom/client";
import { App } from "./App";
import { PulseProvider } from "./store";
import { captureInstallPrompt } from "./pwa";
import "./styles.css";

// Capture the install prompt before the browser may fire it.
captureInstallPrompt();

// Register the service worker for offline support and Web Push.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <PulseProvider>
    <App />
  </PulseProvider>,
);