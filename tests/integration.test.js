/**
 * End-to-end integration test: boots the real hub, registers a mock agent,
 * sends a heartbeat, then verifies the data is served over HTTP and pushed over
 * the WebSocket.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

const here = dirname(fileURLToPath(import.meta.url));
const hubEntry = join(here, "..", "apps", "hub", "dist", "index.js");

async function waitForHealth(baseUrl, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("hub did not become healthy in time");
}

test("hub ingests agent data and serves it over HTTP and WebSocket", async () => {
  const dir = mkdtempSync(join(tmpdir(), "deskpulse-int-"));
  const port = 10000 + Math.floor(Math.random() * 50000);
  const baseUrl = `http://127.0.0.1:${port}`;

  const child = spawn(process.execPath, [hubEntry], {
    env: {
      ...process.env,
      DESKPULSE_PORT: String(port),
      DESKPULSE_HOST: "127.0.0.1",
      DESKPULSE_DB: join(dir, "test.sqlite"),
      DESKPULSE_PASSWORD: "testpass",
      LOG_LEVEL: "silent",
    },
    stdio: "ignore",
  });

  try {
    await waitForHealth(baseUrl);

    // 1. Register a mock agent.
    const regRes = await fetch(`${baseUrl}/api/ingest/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        agentId: "agent-test",
        name: "Test Agent",
        machine: { name: "test-machine", platform: "linux", arch: "x64" },
        capabilities: ["claude-code"],
        version: "0.1.0",
        protocolVersion: 1,
      }),
    });
    assert.equal(regRes.status, 200);
    const reg = await regRes.json();
    assert.ok(reg.token, "registration should return a token");
    assert.equal(reg.created, true);

    // 2. Send a heartbeat carrying one session and one event.
    const hbRes = await fetch(`${baseUrl}/api/ingest/heartbeat`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${reg.token}` },
      body: JSON.stringify({
        agentId: "agent-test",
        serverTime: new Date().toISOString(),
        status: "online",
        sessions: [
          {
            sessionId: "claude-code:int1",
            provider: "claude-code",
            state: "working",
            stateConfidence: "estimated",
            discoverer: "file-scan",
            revision: 1,
            title: "Integration session",
            usage: { inputTokens: 10, outputTokens: 20, confidence: "measured" },
          },
        ],
        events: [
          {
            eventId: "evt-int-1",
            sessionId: "claude-code:int1",
            provider: "claude-code",
            type: "assistant_message",
            message: "hello from the test agent",
            ts: new Date().toISOString(),
          },
        ],
      }),
    });
    assert.equal(hbRes.status, 200);

    // 3. Log in as the user.
    const loginRes = await fetch(`${baseUrl}/api/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "testpass" }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.getSetCookie?.() ?? [];
    const cookie = setCookie[0] ?? loginRes.headers.get("set-cookie");
    assert.ok(cookie, "login should set a session cookie");

    // 4. The state endpoint reflects the ingested data.
    const stateRes = await fetch(`${baseUrl}/api/state`, { headers: { cookie } });
    assert.equal(stateRes.status, 200);
    const state = await stateRes.json();
    assert.equal(state.sessions.length, 1);
    assert.equal(state.sessions[0].title, "Integration session");
    assert.equal(state.machines.length, 1);
    assert.equal(state.usage.totals.inputTokens, 10);
    assert.equal(state.recentEvents.length, 1);

    // 5. The WebSocket pushes a snapshot to an authenticated client.
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie } });
    const snapshot = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("websocket timed out")), 8000);
      ws.on("message", (data) => {
        try {
          const msg = JSON.parse(data.toString());
          if (msg.kind === "snapshot") {
            clearTimeout(timer);
            resolve(msg.snapshot);
          }
        } catch {
          // ignore
        }
      });
      ws.on("error", reject);
    });
    assert.equal(snapshot.sessions.length, 1);
    assert.equal(snapshot.sessions[0].title, "Integration session");
    ws.close();

    // 6. An unauthenticated client is rejected.
    const anonRes = await fetch(`${baseUrl}/api/state`);
    assert.equal(anonRes.status, 401);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await new Promise((resolve) => child.once("close", resolve));
    }
    // Give SQLite a moment to release its file locks before removing the temp dir.
    await new Promise((resolve) => setTimeout(resolve, 250));
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // best effort; a leftover temp dir is harmless
    }
  }
});