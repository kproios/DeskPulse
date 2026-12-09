/**
 * Unit tests for the hub store: session upsert with change detection, usage
 * aggregation and snapshot assembly. Runs against the built hub output using a
 * temporary SQLite database.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "../apps/hub/dist/db.js";
import { Store } from "../apps/hub/dist/store.js";

const here = dirname(fileURLToPath(import.meta.url));
void here;

function makeStore() {
  const dir = mkdtempSync(join(tmpdir(), "deskpulse-store-"));
  const db = openDatabase(join(dir, "test.sqlite"));
  const store = new Store(db, { pricing: {} });
  return {
    store,
    cleanup: () => {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function baseReport(overrides = {}) {
  return {
    sessionId: "claude-code:abc",
    provider: "claude-code",
    state: "working",
    stateConfidence: "estimated",
    discoverer: "file-scan",
    revision: 1,
    usage: { inputTokens: 100, outputTokens: 50, confidence: "measured" },
    currentTask: "task one",
    title: "Task",
    model: "m1",
    ...overrides,
  };
}

test("upsertSession creates then detects real changes", () => {
  const { store, cleanup } = makeStore();
  try {
    const first = store.upsertSession(baseReport(), "agent1", "machine1");
    assert.equal(first.created, true);
    assert.equal(first.changed, true);

    // Identical content (only the revision differs) is not a change.
    const second = store.upsertSession(baseReport({ revision: 2 }), "agent1", "machine1");
    assert.equal(second.created, false);
    assert.equal(second.changed, false);

    // A usage increase is a real change.
    const third = store.upsertSession(
      baseReport({ revision: 3, usage: { inputTokens: 200, outputTokens: 50, confidence: "measured" } }),
      "agent1",
      "machine1",
    );
    assert.equal(third.changed, true);

    const session = store.getSession("claude-code:abc");
    assert.equal(session.usage.inputTokens, 200);
  } finally {
    cleanup();
  }
});

test("buildUsage sums measured tokens across sessions", () => {
  const { store, cleanup } = makeStore();
  try {
    store.upsertSession(
      baseReport({ sessionId: "claude-code:a", usage: { inputTokens: 100, outputTokens: 100, confidence: "measured" }, model: "m1" }),
      "agent1",
      "machine1",
    );
    store.upsertSession(
      baseReport({ sessionId: "codex:b", provider: "codex", state: "error", usage: { inputTokens: 50, outputTokens: 50, confidence: "measured" }, model: "m2" }),
      "agent1",
      "machine1",
    );

    const usage = store.buildUsage();
    assert.equal(usage.totals.inputTokens, 150);
    assert.equal(usage.totals.outputTokens, 150);
    assert.equal(usage.totals.totalTokens, 300);
    assert.equal(usage.totals.confidence, "measured");
    assert.equal(usage.byModel.length, 2);
  } finally {
    cleanup();
  }
});

test("buildSnapshot counts sessions by state", () => {
  const { store, cleanup } = makeStore();
  try {
    store.upsertSession(baseReport({ sessionId: "claude-code:a", state: "working" }), "agent1", "machine1");
    store.upsertSession(baseReport({ sessionId: "claude-code:b", state: "error" }), "agent1", "machine1");
    store.upsertSession(baseReport({ sessionId: "claude-code:c", state: "waiting" }), "agent1", "machine1");

    const snapshot = store.buildSnapshot();
    assert.equal(snapshot.sessions.length, 3);
    assert.equal(snapshot.statusCounts.working, 1);
    assert.equal(snapshot.statusCounts.error, 1);
    assert.equal(snapshot.statusCounts.waiting, 1);
  } finally {
    cleanup();
  }
});

test("usage deltas accumulate into the daily trend", () => {
  const { store, cleanup } = makeStore();
  try {
    // First sighting establishes a baseline (no delta recorded).
    store.upsertSession(
      baseReport({ usage: { inputTokens: 100, outputTokens: 100, confidence: "measured" } }),
      "agent1",
      "machine1",
    );
    const before = store.getDailyUsage(7);

    // A later increase records the delta.
    store.upsertSession(
      baseReport({ revision: 2, usage: { inputTokens: 300, outputTokens: 100, confidence: "measured" } }),
      "agent1",
      "machine1",
    );
    const after = store.getDailyUsage(7);
    const delta = (after[after.length - 1]?.totalTokens ?? 0) - (before[before.length - 1]?.totalTokens ?? 0);
    assert.ok(delta >= 200, `expected a daily delta of at least 200, got ${delta}`);
  } finally {
    cleanup();
  }
});