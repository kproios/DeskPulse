/**
 * OpenAI Codex source.
 *
 * Reads `~/.codex/session_index.jsonl` for session ids, names and recency
 * (measured). For recently active sessions it attempts to decompress the
 * matching zstd rollout and extract token usage; when that is not possible the
 * usage is reported as unavailable rather than guessed.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as zlib from "node:zlib";
import type { SessionState, TokenUsage } from "@deskpulse/protocol";
import {
  eventId,
  type AgentSource,
  type DiscoveredEvent,
  type DiscoveredSession,
  type ScanContext,
  type ScanResult,
} from "./types.js";

interface IndexEntry {
  id: string;
  thread_name?: string;
  updated_at?: string;
}

function hasZstd(): boolean {
  return typeof (zlib as unknown as { zstdDecompressSync?: unknown }).zstdDecompressSync ===
    "function";
}

function readJsonLines(file: string): IndexEntry[] {
  const out: IndexEntry[] = [];
  const text = readFileSync(file, "utf8");
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as IndexEntry);
    } catch {
      // skip malformed lines
    }
  }
  return out;
}

/** Search recent date folders under sessions/ for a rollout matching `id`. */
function findRecentRollout(codexHome: string, id: string, days: number): string | null {
  const sessionsRoot = join(codexHome, "sessions");
  if (!existsSync(sessionsRoot)) return null;
  const now = Date.now();
  for (let d = 0; d <= days; d++) {
    const dt = new Date(now - d * 24 * 60 * 60 * 1000);
    const yyyy = String(dt.getUTCFullYear());
    const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(dt.getUTCDate()).padStart(2, "0");
    const dir = join(sessionsRoot, yyyy, mm, dd);
    if (!existsSync(dir)) continue;
    let files: string[];
    try {
      files = readdirSync(dir);
    } catch {
      continue;
    }
    for (const f of files) {
      if (f.includes(id)) return join(dir, f);
    }
  }
  return null;
}

/** Best-effort extraction of cumulative token usage from a Codex rollout. */
function extractCodexUsage(rolloutPath: string): TokenUsage | undefined {
  if (!hasZstd()) return undefined;
  let text: string;
  try {
    const buf = readFileSync(rolloutPath);
    const decompressed = (zlib as unknown as { zstdDecompressSync: (b: Buffer) => Buffer })
      .zstdDecompressSync(buf);
    text = decompressed.toString("utf8");
  } catch {
    return undefined;
  }

  let inputTokens: number | undefined;
  let outputTokens: number | undefined;
  let reasoningTokens: number | undefined;
  let requests = 0;

  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let obj: unknown;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    const found = findTokenFields(obj);
    if (found) {
      requests += 1;
      if (typeof found.input === "number") inputTokens = found.input;
      if (typeof found.output === "number") outputTokens = found.output;
      if (typeof found.reasoning === "number") reasoningTokens = found.reasoning;
    }
  }

  if (inputTokens === undefined && outputTokens === undefined) return undefined;
  return {
    inputTokens,
    outputTokens,
    thinkingTokens: reasoningTokens,
    requestCount: requests,
    confidence: "measured",
    note: "Parsed from the Codex session rollout.",
  };
}

function findTokenFields(obj: unknown): { input?: number; output?: number; reasoning?: number } | null {
  if (!obj || typeof obj !== "object") return null;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const r = findTokenFields(item);
      if (r) return r;
    }
    return null;
  }
  const record = obj as Record<string, unknown>;
  const pick = (...keys: string[]): number | undefined => {
    for (const k of keys) {
      const v = record[k];
      if (typeof v === "number" && Number.isFinite(v)) return v;
    }
    return undefined;
  };
  const input = pick("input_tokens", "prompt_tokens", "total_input_tokens", "input");
  const output = pick("output_tokens", "completion_tokens", "total_output_tokens", "output");
  const reasoning = pick("reasoning_tokens", "reasoning_output_tokens");
  if (input === undefined && output === undefined && reasoning === undefined) return null;
  return { input, output, reasoning };
}

export class CodexSource implements AgentSource {
  readonly name = "codex";
  readonly providers = ["codex"] as const;

  constructor(
    private readonly codexHome: string,
    private readonly maxSessions: number,
  ) {}

  async scan(ctx: ScanContext): Promise<ScanResult> {
    const sessions: DiscoveredSession[] = [];
    const events: DiscoveredEvent[] = [];
    const indexFile = join(this.codexHome, "session_index.jsonl");
    if (!existsSync(indexFile)) return { sessions, events };

    let entries: IndexEntry[];
    try {
      entries = readJsonLines(indexFile);
    } catch {
      return { sessions, events };
    }

    entries.sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""));
    const limited = entries.slice(0, this.maxSessions);

    for (const entry of limited) {
      if (!entry.id) continue;
      const sessionId = `codex:${entry.id}`;
      const updatedAt = entry.updated_at;
      const cursor = ctx.cursors[sessionId];
      const fresh =
        updatedAt !== undefined && ctx.now - new Date(updatedAt).getTime() < ctx.activeWindowMs;

      const state: SessionState = fresh ? "working" : "idle";

      // Attempt usage extraction for recently active sessions only.
      let usage: TokenUsage | undefined;
      if (fresh) {
        const rollout = findRecentRollout(this.codexHome, entry.id, 7);
        if (rollout) usage = extractCodexUsage(rollout);
      }

      // Emit a note when the session's updated_at changes since last scan.
      if (cursor && cursor.lastState && updatedAt && cursor.lastState !== updatedAt) {
        events.push({
          eventId: eventId(["codex", entry.id, updatedAt, "updated"]),
          sessionId,
          provider: "codex",
          type: "note",
          title: entry.thread_name ?? "Codex session",
          message: "Session activity updated.",
          ts: updatedAt,
        });
      }

      sessions.push({
        sessionId,
        provider: "codex",
        nativeId: entry.id,
        title: entry.thread_name,
        projectName: entry.thread_name,
        currentTask: entry.thread_name,
        state,
        stateConfidence: "estimated",
        lastActivityAt: updatedAt,
        usage,
        discoverer: "file-scan",
      });

      ctx.cursors[sessionId] = {
        cursor: 0,
        mtimeMs: updatedAt ? new Date(updatedAt).getTime() : 0,
        lineNo: 0,
        lastState: updatedAt,
        revision: (cursor?.revision ?? 0) + 1,
      };
    }

    return { sessions, events };
  }
}