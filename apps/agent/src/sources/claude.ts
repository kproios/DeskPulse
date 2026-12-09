/**
 * Claude Code source.
 *
 * Discovers sessions by scanning the JSONL transcripts under the Claude
 * projects directory (one folder per project, one file per session). Token
 * usage, model, branch and task text are read directly from the transcript
 * (measured); the working/idle/waiting state is inferred from recency and the
 * last message (estimated) and labelled as such.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import type {
  Confidence,
  EventType,
  SessionState,
  TokenUsage,
} from "@deskpulse/protocol";
import {
  eventId,
  type AgentSource,
  type DiscoveredEvent,
  type DiscoveredSession,
  type ScanContext,
  type ScanResult,
} from "./types.js";

interface ContentScan {
  texts: string[];
  toolNames: string[];
  hasToolResult: boolean;
  isErrorToolResult: boolean;
}

function scanContent(content: unknown): ContentScan {
  const out: ContentScan = { texts: [], toolNames: [], hasToolResult: false, isErrorToolResult: false };
  if (typeof content === "string") {
    out.texts.push(content);
    return out;
  }
  if (!Array.isArray(content)) return out;
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const b = block as Record<string, unknown>;
    if (b.type === "text" && typeof b.text === "string") out.texts.push(b.text);
    else if (b.type === "tool_use" && typeof b.name === "string") out.toolNames.push(b.name);
    else if (b.type === "tool_result") {
      out.hasToolResult = true;
      if (b.is_error === true) out.isErrorToolResult = true;
    }
  }
  return out;
}

function stripSystemReminders(text: string): string {
  return text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, " ");
}

function cleanTask(text: string): string {
  return stripSystemReminders(text)
    .replace(/\s+/g, " ")
    .trim();
}

function trunc(text: string, max: number): string {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}

function baselineUsage(): Required<Pick<TokenUsage, "confidence">> & TokenUsage {
  return { confidence: "measured" };
}

export class ClaudeSource implements AgentSource {
  readonly name = "claude-code";
  readonly providers = ["claude-code"] as const;
  private readonly cache = new Map<string, DiscoveredSession>();

  constructor(private readonly projectsDir: string) {}

  async scan(ctx: ScanContext): Promise<ScanResult> {
    const sessions: DiscoveredSession[] = [];
    const events: DiscoveredEvent[] = [];
    if (!existsSync(this.projectsDir)) return { sessions, events };

    let projectDirs: string[];
    try {
      projectDirs = readdirSync(this.projectsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name);
    } catch {
      return { sessions, events };
    }

    for (const dirName of projectDirs) {
      const projectPath = join(this.projectsDir, dirName);
      let files: string[];
      try {
        files = readdirSync(projectPath).filter((f) => f.endsWith(".jsonl"));
      } catch {
        continue;
      }
      for (const file of files) {
        const session = this.processFile(join(projectPath, file), dirName, ctx, events);
        if (session) sessions.push(session);
      }
    }
    return { sessions, events };
  }

  private processFile(
    fullPath: string,
    projectSlug: string,
    ctx: ScanContext,
    events: DiscoveredEvent[],
  ): DiscoveredSession | null {
    let stat;
    try {
      stat = statSync(fullPath);
    } catch {
      return null;
    }
    const nativeId = basename(fullPath, ".jsonl");
    const sessionId = `claude-code:${nativeId}`;
    const cursor = ctx.cursors[sessionId];

    // Skip unchanged files using mtime as the change signal.
    if (cursor && cursor.mtimeMs === stat.mtimeMs && this.cache.has(sessionId)) {
      return this.cache.get(sessionId) ?? null;
    }

    let content: string;
    try {
      content = readFileSync(fullPath, "utf8");
    } catch {
      return this.cache.get(sessionId) ?? null;
    }

    const lines = content.split("\n");
    const prevLineNo = cursor?.lineNo ?? 0;

    const usage: TokenUsage = baselineUsage();
    let requestCount = 0;
    let turnCount = 0;
    let title: string | undefined;
    let model: string | undefined;
    let cwd: string | undefined;
    let gitBranch: string | undefined;
    let startedAt: string | undefined;
    let lastAssistantStop: string | undefined;
    let lastAssistantTs: string | undefined;
    let lastUserTs: string | undefined;
    let errorRecent = false;
    const newEvents: DiscoveredEvent[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line || !line.trim()) continue;
      let entry: Record<string, unknown>;
      try {
        entry = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }

      const ts = typeof entry.timestamp === "string" ? entry.timestamp : undefined;
      if (ts && !startedAt) startedAt = ts;
      if (typeof entry.cwd === "string") cwd = entry.cwd;
      if (typeof entry.gitBranch === "string" && entry.gitBranch !== "HEAD") {
        gitBranch = entry.gitBranch;
      }

      const type = entry.type;

      if (type === "custom-title" || type === "agent-name") {
        const candidate =
          (typeof entry.title === "string" && entry.title) ||
          (typeof entry.customTitle === "string" && entry.customTitle) ||
          (typeof entry.name === "string" && entry.name) ||
          (typeof entry.agentName === "string" && entry.agentName);
        if (candidate) title = trunc(candidate, 80);
      }

      if (type === "assistant") {
        const message = (entry.message ?? {}) as Record<string, unknown>;
        requestCount += 1;
        if (typeof message.model === "string") model = message.model;
        const stop = typeof message.stop_reason === "string" ? message.stop_reason : undefined;
        if (stop) {
          lastAssistantStop = stop;
          lastAssistantTs = ts;
        }
        const u = message.usage as Record<string, unknown> | undefined;
        if (u) {
          usage.inputTokens = (usage.inputTokens ?? 0) + num(u.input_tokens);
          usage.cacheWriteTokens =
            (usage.cacheWriteTokens ?? 0) + num(u.cache_creation_input_tokens);
          usage.cacheReadTokens = (usage.cacheReadTokens ?? 0) + num(u.cache_read_input_tokens);
          usage.outputTokens = (usage.outputTokens ?? 0) + num(u.output_tokens);
          const details = u.output_tokens_details as Record<string, unknown> | undefined;
          if (details) usage.thinkingTokens = (usage.thinkingTokens ?? 0) + num(details.thinking_tokens);
        }
        const scanned = scanContent(message.content);
        for (const toolName of scanned.toolNames) {
          if (i >= prevLineNo) {
            newEvents.push({
              eventId: eventId(["claude", nativeId, i, "tool", toolName]),
              sessionId,
              provider: "claude-code",
              type: "tool_use",
              title: toolName,
              ts: ts ?? new Date(stat.mtimeMs).toISOString(),
            });
          }
        }
        const textBlock = scanned.texts.filter((t) => cleanTask(t).length > 0);
        if (textBlock.length && i >= prevLineNo) {
          newEvents.push({
            eventId: eventId(["claude", nativeId, i, "assistant"]),
            sessionId,
            provider: "claude-code",
            type: "assistant_message",
            message: trunc(cleanTask(textBlock.join(" ")), 280),
            ts: ts ?? new Date(stat.mtimeMs).toISOString(),
          });
        }
      }

      if (type === "user") {
        const message = (entry.message ?? {}) as Record<string, unknown>;
        const scanned = scanContent(message.content);
        if (!scanned.hasToolResult) {
          const humanText = cleanTask(scanned.texts.join(" "));
          if (humanText.length > 0) {
            turnCount += 1;
            lastUserTs = ts;
            if (!title) title = trunc(humanText, 80);
            if (i >= prevLineNo) {
              newEvents.push({
                eventId: eventId(["claude", nativeId, i, "user"]),
                sessionId,
                provider: "claude-code",
                type: "user_message",
                message: trunc(humanText, 280),
                ts: ts ?? new Date(stat.mtimeMs).toISOString(),
              });
            }
          }
        } else if (scanned.isErrorToolResult && i >= prevLineNo) {
          errorRecent = true;
          newEvents.push({
            eventId: eventId(["claude", nativeId, i, "toolerr"]),
            sessionId,
            provider: "claude-code",
            type: "error",
            message: "A tool call returned an error.",
            ts: ts ?? new Date(stat.mtimeMs).toISOString(),
          });
        }
      }

      if (type === "system" && i >= prevLineNo) {
        const level = entry.level ?? entry.severity;
        if (level === "error" || level === "warning") {
          errorRecent = level === "error";
          newEvents.push({
            eventId: eventId(["claude", nativeId, i, "system"]),
            sessionId,
            provider: "claude-code",
            type: "error",
            message: trunc(String(entry.message ?? entry.content ?? "System message"), 200),
            ts: ts ?? new Date(stat.mtimeMs).toISOString(),
          });
        }
      }
    }

    // Only emit a bounded number of events per scan to avoid flooding.
    const capped = newEvents.length > 300 ? newEvents.slice(-300) : newEvents;
    for (const e of capped) events.push(e);

    const lastActivityAt = new Date(stat.mtimeMs).toISOString();
    const state = deriveState({
      now: ctx.now,
      mtimeMs: stat.mtimeMs,
      activeWindowMs: ctx.activeWindowMs,
      lastAssistantStop,
      lastAssistantTs,
      lastUserTs,
      errorRecent,
    });

    const projectName = cwd ? basename(cwd) : prettySlug(projectSlug);

    const session: DiscoveredSession = {
      sessionId,
      provider: "claude-code",
      nativeId,
      title,
      projectName,
      cwd,
      gitBranch,
      model,
      state: state.state,
      stateConfidence: state.confidence,
      startedAt,
      lastActivityAt,
      currentTask: title,
      turnCount,
      usage: requestCount > 0 ? { ...usage, requestCount } : undefined,
      discoverer: "file-scan",
    };

    this.cache.set(sessionId, session);
    ctx.cursors[sessionId] = {
      cursor: content.length,
      mtimeMs: stat.mtimeMs,
      lineNo: lines.length,
      lastState: session.state,
      revision: (cursor?.revision ?? 0) + 1,
    };
    return session;
  }
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function prettySlug(slug: string): string {
  // Claude encodes project paths as slugs; recover a readable tail.
  const parts = slug.split("-").filter(Boolean);
  return parts.slice(-2).join("-") || slug;
}

interface StateInput {
  now: number;
  mtimeMs: number;
  activeWindowMs: number;
  lastAssistantStop?: string;
  lastAssistantTs?: string;
  lastUserTs?: string;
  errorRecent: boolean;
}

/**
 * Infer a session state from transcript recency and the final message. This is
 * an estimate, so callers label it `estimated`.
 */
export function deriveState(input: StateInput): { state: SessionState; confidence: Confidence } {
  const fresh = input.now - input.mtimeMs < input.activeWindowMs;
  const confidence: Confidence = "estimated";

  if (input.errorRecent && fresh) return { state: "error", confidence };

  if (input.lastAssistantStop) {
    if (input.lastAssistantStop === "end_turn") {
      return { state: fresh ? "working" : "completed", confidence };
    }
    if (input.lastAssistantStop === "tool_use") {
      return { state: fresh ? "working" : "waiting", confidence };
    }
    return { state: fresh ? "working" : "idle", confidence };
  }

  if (input.lastUserTs) {
    return { state: fresh ? "working" : "idle", confidence };
  }

  return { state: fresh ? "working" : "idle", confidence };
}