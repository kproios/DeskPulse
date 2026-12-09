/**
 * Unit tests for the Claude Code discovery source.
 *
 * These run against the built agent output and a small transcript fixture, so
 * they exercise the real parsing logic (usage totals, titles, state, events).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { utimesSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ClaudeSource } from "../apps/agent/dist/sources/claude.js";

const here = dirname(fileURLToPath(import.meta.url));
const projectsDir = join(here, "fixtures", "claude-projects");
const sessionFile = join(
  projectsDir,
  "C--work-myapp",
  "550e8400-e29b-41d4-a716-446655440000.jsonl",
);

function freshScan() {
  // Make the fixture "fresh" so recency-based state is deterministic.
  const now = new Date();
  utimesSync(sessionFile, now, now);
  return new ClaudeSource(projectsDir).scan({
    activeWindowMs: 90_000,
    now: Date.now(),
    cursors: {},
  });
}

test("ClaudeSource discovers a session with measured usage and metadata", async () => {
  const result = await freshScan();
  assert.equal(result.sessions.length, 1);

  const s = result.sessions[0];
  assert.equal(s.provider, "claude-code");
  assert.equal(s.nativeId, "550e8400-e29b-41d4-a716-446655440000");
  assert.equal(s.title, "Fix the login bug");
  assert.equal(s.model, "claude-opus-4");
  assert.equal(s.projectName, "myapp");
  assert.equal(s.gitBranch, "main");
  assert.equal(s.turnCount, 1);

  assert.equal(s.usage.confidence, "measured");
  assert.equal(s.usage.inputTokens, 450); // 100 + 150 + 200
  assert.equal(s.usage.outputTokens, 250); // 50 + 80 + 120
  assert.equal(s.usage.cacheReadTokens, 6000); // 1000 + 2000 + 3000
  assert.equal(s.usage.cacheWriteTokens, 200);
  assert.equal(s.usage.thinkingTokens, 20);
  assert.equal(s.usage.requestCount, 3);
});

test("ClaudeSource infers a working state for a fresh session", async () => {
  const result = await freshScan();
  const s = result.sessions[0];
  // The last transcript entry is an assistant end_turn and the file is fresh.
  assert.equal(s.state, "working");
  assert.equal(s.stateConfidence, "estimated");
});

test("ClaudeSource emits timeline events for new transcript activity", async () => {
  const result = await freshScan();
  const types = result.events.map((e) => e.type);
  assert.ok(types.includes("user_message"), "expected a user_message event");
  assert.ok(types.includes("tool_use"), "expected a tool_use event");
  assert.ok(
    types.filter((t) => t === "assistant_message").length >= 1,
    "expected assistant_message events",
  );
  // Event ids are stable for de-duplication.
  for (const e of result.events) {
    assert.ok(e.eventId && e.eventId.length > 0);
    assert.ok(e.ts);
  }
});

test("ClaudeSource does not re-emit events for an unchanged file", async () => {
  const cursors = {};
  const source = new ClaudeSource(projectsDir);
  const first = await source.scan({ activeWindowMs: 90_000, now: Date.now(), cursors });
  assert.ok(first.events.length > 0);

  const second = await source.scan({
    activeWindowMs: 90_000,
    now: Date.now(),
    cursors,
  });
  assert.equal(second.events.length, 0, "no new events expected on rescan");
  assert.equal(second.sessions.length, 1, "session still reported from cache");
});