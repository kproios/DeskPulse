/**
 * Hub configuration, loaded from environment variables (and an optional .env
 * file in the working directory). Every value has a safe default so the hub
 * boots with no configuration at all.
 */

import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { DEFAULT_HUB_PORT } from "@deskpulse/protocol";

export interface PricingConfig {
  inputPerMtok?: number;
  outputPerMtok?: number;
  cacheReadPerMtok?: number;
  cacheWritePerMtok?: number;
}

export interface HubConfig {
  port: number;
  host: string;
  password: string;
  /** Signing secret; empty until resolved from the database on first boot. */
  secret: string;
  tokenTtlMs: number;
  dbPath: string;
  agentTimeoutMs: number;
  vapid: {
    publicKey: string;
    privateKey: string;
    subject: string;
  };
  pricing: PricingConfig;
}

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

function floatEnv(name: string): number | undefined {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return undefined;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : undefined;
}

function strEnv(name: string, fallback = ""): string {
  const raw = process.env[name];
  return raw === undefined || raw.trim() === "" ? fallback : raw.trim();
}

/** Load a .env file from the current directory if one exists. */
function loadDotEnv(): void {
  const candidates = [".env", "../.env"];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      try {
        process.loadEnvFile(candidate);
      } catch {
        // Ignore malformed files; real environment variables still apply.
      }
      return;
    }
  }
}

export function loadConfig(): HubConfig {
  loadDotEnv();
  return {
    port: intEnv("DESKPULSE_PORT", DEFAULT_HUB_PORT),
    host: strEnv("DESKPULSE_HOST", "0.0.0.0"),
    password: strEnv("DESKPULSE_PASSWORD", ""),
    secret: strEnv("DESKPULSE_SECRET", ""),
    tokenTtlMs: intEnv("DESKPULSE_TOKEN_TTL_MS", 30 * 24 * 60 * 60 * 1000),
    dbPath: strEnv("DESKPULSE_DB", "./data/deskpulse.sqlite"),
    agentTimeoutMs: intEnv("DESKPULSE_AGENT_TIMEOUT_MS", 45_000),
    vapid: {
      publicKey: strEnv("DESKPULSE_VAPID_PUBLIC_KEY", ""),
      privateKey: strEnv("DESKPULSE_VAPID_PRIVATE_KEY", ""),
      subject: strEnv("DESKPULSE_VAPID_SUBJECT", "mailto:deskpulse@localhost"),
    },
    pricing: {
      inputPerMtok: floatEnv("DESKPULSE_PRICE_INPUT_PER_MTOK"),
      outputPerMtok: floatEnv("DESKPULSE_PRICE_OUTPUT_PER_MTOK"),
      cacheReadPerMtok: floatEnv("DESKPULSE_PRICE_CACHE_READ_PER_MTOK"),
      cacheWritePerMtok: floatEnv("DESKPULSE_PRICE_CACHE_WRITE_PER_MTOK"),
    },
  };
}

/** Generate a random signing secret for first boot. */
export function generateSecret(): string {
  return randomBytes(32).toString("base64url");
}