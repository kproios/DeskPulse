# DeskPulse architecture

DeskPulse is a small, self-hosted system made of three components that share a typed protocol.
This document explains the data model, the wire protocol and the design decisions behind them.

## Components

```
                 ┌────────────────────────────────────────────┐
                 │                  Hub (Node)                 │
                 │  Fastify HTTP + WebSocket + SQLite (node:sqlite)
   agents ──────▶│   • ingest API  (register / heartbeat)      │
  (per machine)  │   • web API     (state / timeline / usage)  │
                 │   • WebSocket fan-out to the PWA            │
                 │   • Web Push (VAPID) notifications          │
                 │   • serves the compiled PWA                 │
                 └───────────────▲────────────────────────────┘
                                 │ HTTP (same origin) + WebSocket
                 ┌───────────────┴────────────────────────────┐
                 │            Web app (React PWA)              │
                 └────────────────────────────────────────────┘
```

- **`packages/protocol`** — shared TypeScript types, constants and wire-protocol shapes. Consumed by
  the hub, the agent and the web app so all three agree on the data model.
- **`apps/hub`** — the server. Uses Fastify for HTTP, `ws` for WebSocket, and Node's built-in
  `node:sqlite` for storage (no native dependencies, no external database).
- **`apps/agent`** — a dependency-light daemon. It discovers sessions on the local machine and
  reports them to the hub over HTTP. It also executes remote commands the hub queues.
- **`apps/web`** — a React + Vite single-page app compiled to static assets that the hub serves.
  It is a PWA (manifest + service worker) so it can be installed on a phone.

## Data model

The hub persists everything in SQLite. The main tables:

- **`agents` / `machines`** — the daemons and the computers they run on, with online/offline state
  driven by heartbeats.
- **`sessions`** — one row per discovered AI-agent session, including state, model, task text and a
  JSON blob of measured token usage.
- **`events`** — the unified activity timeline (messages, tool use, errors, commands). Event ids are
  content-derived so re-delivery is de-duplicated.
- **`usage_daily`** — per-day token deltas, accumulated as sessions report usage increases.
- **`notifications`**, **`push_subscriptions`**, **`commands`**, **`allowances`**, **`meta`** —
  supporting state.

## Confidence: measured / estimated / unavailable

A core DeskPulse principle is honesty about data quality. Every usage figure carries a confidence:

- **measured** — read directly from a transcript, API or log (e.g. Claude token counts).
- **estimated** — derived from measured data through a stated assumption (e.g. cost from tokens ×
  configured prices).
- **unavailable** — no source exposes it; the UI shows a gap rather than a guess.

The same principle applies to session state: token usage is measured, but working/idle/waiting is
*inferred* from transcript recency and the final message, and is labelled estimated.

## Wire protocol

Agents talk to the hub over HTTP:

1. `POST /api/ingest/register` — announce the agent and its machine; the hub returns a bearer token.
2. `POST /api/ingest/heartbeat` — repeat every few seconds, carrying changed sessions, new events
   and allowance figures; the hub returns any queued commands.
3. `POST /api/ingest/command-result` — report the outcome of an executed command.

The web app talks to the hub over HTTP (cookie session) and a WebSocket (`/ws`). The hub pushes a
full snapshot on connect, then compact deltas as agents report changes.

Large backfills are delivered in bounded batches: an agent keeps undelivered events in a persisted
pending buffer so a restart never loses them and a request never exceeds the hub's body limit.

## Discovery sources

- **Claude Code** — scans `~/.claude/projects/<project>/<session>.jsonl`. Sums `message.usage`
  across assistant entries for measured tokens, extracts titles/models/branches and infers state.
- **Codex** — reads `~/.codex/session_index.jsonl` for session names and recency, and optionally
  decompresses zstd rollouts for token usage.
- **Ollama** — probes the local Ollama API for models loaded in memory.

Sources are pluggable: each implements a small `AgentSource` interface, so new backends can be added
without touching the hub or the web app.

## Security

- The web UI is protected by a password that yields a signed, expiring session cookie.
- Agents authenticate with a bearer token; only its SHA-256 hash is stored.
- The hub binds to a configurable interface; put it behind Tailscale or a reverse proxy for remote
  access. There is no telemetry and no outbound calls except Web Push delivery.

## Why these choices

- **`node:sqlite`** keeps the deployment a single `npm install` with zero native builds.
- **HTTP heartbeats instead of agent WebSockets** keep the agent trivial and stateless; commands
  arrive within one heartbeat interval.
- **Content-derived event ids** make delivery idempotent across restarts and retries.
- **A shared protocol package** keeps the three components in lockstep without a code generator.