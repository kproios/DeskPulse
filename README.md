# DeskPulse

**A self-hosted, mobile-first command center for your AI agents.**

DeskPulse gives you a single screen — installable on your phone as a PWA — that tells you, at a
glance, what your AI agents across every computer are doing: which are working, which are idle,
which are waiting for you, which errored, what each is working on, how much of your usage
allowance is left, and when limits reset. It discovers existing agent sessions automatically and
never invents a number it cannot measure.

![DeskPulse home](docs/screenshot-home.png)

## Features

- **One screen for every agent.** Live status for Claude Code, OpenAI Codex and local models
  (e.g. Ollama/Qwen) running on Windows, macOS and Linux machines.
- **Actionable, not noisy.** A "needs your attention" queue, live status tiles and a unified
  activity timeline surface what matters first.
- **Automatic session discovery.** DeskPulse reads agent transcripts and APIs on each machine to
  find sessions — no manual registration.
- **Honest usage data.** Token counts are read from transcripts and labelled **measured**; derived
  costs are labelled **estimated**; anything a source does not expose is shown as **unavailable**.
  DeskPulse never fabricates usage statistics.
- **Allowances & resets.** Subscription allowance and rate-limit windows, with reset times, where a
  source provides them.
- **Notifications.** Get alerted when an agent finishes, errors, hits a usage limit or needs your
  input — in-app in real time, and via Web Push on an installed PWA.
- **Remote control.** Where supported, send an instruction, approve/deny, resume or interrupt a
  session from your phone.
- **Works over LAN and Tailscale.** The hub binds to any interface; reach it from anywhere your
  network can.
- **Lightweight & free.** Node.js + SQLite, no external database, no paid services, no telemetry.

## How it works

DeskPulse is made of three small pieces that share a typed protocol:

| Component | Role |
|---|---|
| **Hub** (`apps/hub`) | The server. Ingests from agents, stores everything in SQLite, serves the PWA, pushes live updates over a WebSocket and sends Web Push notifications. |
| **Agent** (`apps/agent`) | A tiny daemon you run on each computer. It discovers local agent sessions and reports them to the hub, and executes remote commands. |
| **Web app** (`apps/web`) | The mobile-first PWA. Connects to the hub over HTTP/WebSocket and is installable on iOS/Android/desktop. |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the data model and wire protocol, and
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for step-by-step setup.

## Quick start

Requires **Node.js 20+**.

```bash
# 1. Install dependencies and build everything
npm install
npm run build

# 2. Start the hub (it prints a generated password on first run if you don't set one)
DESKPULSE_PASSWORD=your-password npm start

# 3. On each computer you want to monitor, start an agent
DESKPULSE_HUB_URL=http://<hub-address>:8790 npm run agent
```

Open `http://<hub-address>:8790`, sign in with your password, and your agents appear within a few
seconds.

## Configuration

Everything is optional; sensible defaults apply. Copy `.env.example` to `.env` or set environment
variables.

| Variable | Default | Purpose |
|---|---|---|
| `DESKPULSE_PORT` | `8790` | Port the hub listens on. |
| `DESKPULSE_HOST` | `0.0.0.0` | Interface to bind (`0.0.0.0` for LAN/Tailscale). |
| `DESKPULSE_PASSWORD` | generated | Password for the web UI. |
| `DESKPULSE_DB` | `./data/deskpulse.sqlite` | SQLite database path. |
| `DESKPULSE_AGENT_TIMEOUT_MS` | `45000` | How long an agent may be quiet before it is marked offline. |
| `DESKPULSE_PRICE_*_PER_MTOK` | — | USD per 1M tokens, to estimate API spend from measured tokens. |
| `DESKPULSE_VAPID_*` | generated | Web Push keys (generated and persisted on first run). |

Agent-side settings (`DESKPULSE_HUB_URL`, `DESKPULSE_DISABLE_CLAUDE`, etc.) are documented in
`.env.example` and `apps/agent/src/config.ts`.

## Data sources & confidence

| Source | What DeskPulse reads | Confidence |
|---|---|---|
| **Claude Code** | `~/.claude/projects/*/*.jsonl` transcripts | Token usage **measured**; working/idle state **estimated** from recency. |
| **Codex** | `~/.codex/session_index.jsonl` (+ zstd rollouts for tokens) | Names/recency **measured**; tokens **measured** where rollouts parse, else **unavailable**. |
| **Ollama / local models** | Local Ollama API (`/api/ps`, `/api/tags`) | Loaded models **measured**; token usage **unavailable** (the API does not expose it). |

Every figure in the UI carries its confidence so you always know what is measured, estimated or
simply not available.

## Install on your phone (PWA)

- **iPhone:** open the DeskPulse URL in Safari → tap **Share** → **Add to Home Screen**. Launch it
  like an app; enable push notifications from Settings for alerts.
- **Android/desktop:** use the browser's **Install** prompt (Settings → Install DeskPulse).

## Development

```bash
npm run build     # build protocol, agent, hub and web
npm test          # build the Node packages and run the test suite
npm run dev:web   # Vite dev server (proxies /api and /ws to a running hub)
```

The repository is a small npm-workspaces monorepo: `packages/protocol` (shared types), `apps/hub`,
`apps/agent`, `apps/web`.

## Docker

```bash
docker compose up -d
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for Docker, systemd and Tailscale guidance.

## License

[MIT](LICENSE)