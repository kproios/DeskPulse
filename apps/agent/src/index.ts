/**
 * DeskPulse agent entrypoint.
 *
 * Discovers AI-agent sessions on this machine and reports them to the hub.
 * Run it on every computer you want DeskPulse to watch.
 */

import { hostname } from "node:os";
import { loadConfig } from "./config.js";
import { Reporter } from "./reporter.js";
import { StateStore } from "./state.js";

function main(): void {
  const config = loadConfig();
  const stateStore = new StateStore(config.stateDir);
  const state = stateStore.load();
  const reporter = new Reporter(config, stateStore);

  const sources: string[] = [];
  if (config.sources.claude) sources.push("claude-code");
  if (config.sources.codex) sources.push("codex");
  if (config.sources.ollama) sources.push("ollama");

  console.log("DeskPulse agent");
  console.log(`  agent id : ${state.agentId}`);
  console.log(`  hub      : ${config.hubUrl}`);
  console.log(`  sources  : ${sources.length ? sources.join(", ") : "(none enabled)"}`);
  console.log(`  state    : ${config.stateDir}`);
  console.log(`  machine  : ${hostname()}`);

  reporter.start();

  const shutdown = (signal: string): void => {
    console.log(`\nreceived ${signal}, stopping`);
    reporter.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main();