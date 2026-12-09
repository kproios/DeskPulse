/**
 * DeskPulse hub entrypoint.
 *
 * Boots the server, prints connection details, marks stale agents offline on a
 * timer and shuts down cleanly on SIGINT/SIGTERM.
 */

import { randomBytes } from "node:crypto";
import { loadConfig } from "./config.js";
import { createHub } from "./server.js";

function generatePassword(): string {
  // A short, readable-ish random password for first run.
  return randomBytes(9).toString("base64url");
}

async function main(): Promise<void> {
  const config = loadConfig();

  let passwordNote = "";
  if (!config.password) {
    config.password = generatePassword();
    passwordNote = config.password;
  }

  const hub = await createHub(config);
  const { app, services } = hub;

  await app.listen({ port: config.port, host: config.host });

  const addresses = describeAddresses(config.host);
  app.log.info("DeskPulse hub is running");
  for (const addr of addresses) app.log.info(`  → ${addr}`);
  if (passwordNote) {
    app.log.info(`  login password (generated): ${passwordNote}`);
  }

  // Periodically mark agents whose heartbeats have gone stale.
  const sweepMs = Math.max(5_000, Math.floor(config.agentTimeoutMs / 2));
  const timer = setInterval(() => {
    const offlineIds = services.store.markStaleAgentsOffline(config.agentTimeoutMs);
    if (offlineIds.length === 0) return;
    for (const agentId of offlineIds) {
      const agent = services.store.getAgentById(agentId);
      services.store.addNotification({
        type: "agent_offline",
        title: `${agent?.name ?? "An agent"} went offline`,
        body: "The agent stopped sending heartbeats.",
        agentId,
      });
    }
    services.ws.broadcastSnapshot();
  }, sweepMs);
  timer.unref?.();

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info(`received ${signal}, shutting down`);
    clearInterval(timer);
    await hub.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

function describeAddresses(host: string): string[] {
  if (host === "0.0.0.0" || host === "::") {
    return [
      `http://localhost:${process.env.DESKPULSE_PORT ?? 8790}`,
      "http://<lan-or-tailscale-ip>:8790",
    ];
  }
  return [`http://${host}:${process.env.DESKPULSE_PORT ?? 8790}`];
}

main().catch((err) => {
  console.error("DeskPulse hub failed to start:", err);
  process.exit(1);
});