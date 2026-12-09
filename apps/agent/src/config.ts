/**
 * Agent configuration, loaded from environment variables (and an optional .env
 * file). The agent needs only the hub URL to start; everything else has a
 * sensible default.
 */

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { DEFAULT_HUB_PORT, PROVIDERS, type Provider } from "@deskpulse/protocol";

export interface CommandTemplates {
  /** Shell command run for an "instruction"/"resume" on a given provider. */
  [provider: string]: string | undefined;
}

export interface AgentConfig {
  hubUrl: string;
  agentId: string;
  agentName: string;
  stateDir: string;
  scanIntervalMs: number;
  heartbeatTimeoutMs: number;
  /** Freshness window (ms) within which a session counts as "active". */
  activeWindowMs: number;
  sources: {
    claude: boolean;
    codex: boolean;
    ollama: boolean;
  };
  paths: {
    claudeProjects: string;
    codexHome: string;
  };
  ollamaUrl: string;
  /** Max Codex sessions to inspect from the index. */
  codexMaxSessions: number;
  commandTemplates: CommandTemplates;
  enabledProviders: Provider[];
}

function env(name: string): string | undefined {
  const v = process.env[name];
  return v === undefined || v.trim() === "" ? undefined : v.trim();
}

function loadDotEnv(): void {
  for (const candidate of [".env", "../.env", "../../.env"]) {
    if (existsSync(candidate)) {
      try {
        process.loadEnvFile(candidate);
      } catch {
        // ignore
      }
      return;
    }
  }
}

export function loadConfig(): AgentConfig {
  loadDotEnv();

  const port = env("DESKPULSE_PORT") ?? String(DEFAULT_HUB_PORT);
  const hubUrl = env("DESKPULSE_HUB_URL") ?? `http://127.0.0.1:${port}`;

  const enabledProviders = (env("DESKPULSE_PROVIDERS")?.split(",")
    .map((s) => s.trim())
    .filter((s): s is Provider => (PROVIDERS as readonly string[]).includes(s)) ?? [
    "claude-code",
    "codex",
    "ollama",
  ]) as Provider[];

  return {
    hubUrl: hubUrl.replace(/\/$/, ""),
    agentId: env("DESKPULSE_AGENT_ID") ?? "",
    agentName: env("DESKPULSE_AGENT_NAME") ?? "",
    stateDir: env("DESKPULSE_AGENT_DIR") ?? resolve(homedir(), ".deskpulse"),
    scanIntervalMs: Number.parseInt(env("DESKPULSE_SCAN_INTERVAL_MS") ?? "4000", 10) || 4000,
    heartbeatTimeoutMs: Number.parseInt(env("DESKPULSE_TIMEOUT_MS") ?? "10000", 10) || 10000,
    activeWindowMs: Number.parseInt(env("DESKPULSE_ACTIVE_WINDOW_MS") ?? "90000", 10) || 90000,
    sources: {
      claude: env("DESKPULSE_DISABLE_CLAUDE") !== "1" && enabledProviders.includes("claude-code"),
      codex: env("DESKPULSE_DISABLE_CODEX") !== "1" && enabledProviders.includes("codex"),
      ollama: env("DESKPULSE_DISABLE_OLLAMA") !== "1" && enabledProviders.includes("ollama"),
    },
    paths: {
      claudeProjects:
        env("DESKPULSE_CLAUDE_PROJECTS") ?? resolve(homedir(), ".claude", "projects"),
      codexHome: env("DESKPULSE_CODEX_HOME") ?? resolve(homedir(), ".codex"),
    },
    ollamaUrl: env("DESKPULSE_OLLAMA_URL") ?? "http://127.0.0.1:11434",
    codexMaxSessions: Number.parseInt(env("DESKPULSE_CODEX_MAX_SESSIONS") ?? "40", 10) || 40,
    commandTemplates: {
      "claude-code":
        env("DESKPULSE_CMD_CLAUDE") ??
        'claude -p "{{instruction}}" --resume "{{nativeId}}"',
      codex: env("DESKPULSE_CMD_CODEX") ?? 'codex exec "{{instruction}}"',
      ollama: env("DESKPULSE_CMD_OLLAMA") ?? "",
    },
    enabledProviders,
  };
}