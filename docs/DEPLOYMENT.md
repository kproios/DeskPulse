# DeskPulse deployment

DeskPulse is designed to be easy to run on a home server, a laptop, a VPS or a container. There are
no external database or paid dependencies.

## Requirements

- **Node.js 20 or newer** on the machine that runs the hub.
- Optionally **Docker** for containerised deployment.
- Each computer you want to monitor runs a small **agent** (also Node.js).

## 1. Run the hub

### Bare metal / VM

```bash
git clone <your-fork-url> deskpulse
cd deskpulse
npm install
npm run build

# Set a password and start. On first run without a password, one is generated and printed.
DESKPULSE_PASSWORD=change-me npm start
```

The hub listens on port `8790` by default and binds `0.0.0.0`, so it is reachable on your LAN.

### systemd (Linux)

```ini
# /etc/systemd/system/deskpulse.service
[Unit]
Description=DeskPulse hub
After=network.target

[Service]
WorkingDirectory=/opt/deskpulse
ExecStart=/usr/bin/node apps/hub/dist/index.js
Restart=on-failure
Environment=DESKPULSE_PASSWORD=change-me
Environment=DESKPULSE_DB=/var/lib/deskpulse/deskpulse.sqlite

[Install]
WantedBy=multi-user.target
```

### Docker

```bash
docker compose up -d
```

This builds the image and runs the hub, persisting the database in a named volume. See the
`Dockerfile` and `docker-compose.yml` in the repository root.

## 2. Run an agent on each computer

On every machine whose agents you want to see:

```bash
cd deskpulse
DESKPULSE_HUB_URL=http://<hub-address>:8790 npm run agent
```

The agent discovers Claude Code, Codex and Ollama sessions by default. Disable any source with
`DESKPULSE_DISABLE_CLAUDE=1`, `DESKPULSE_DISABLE_CODEX=1` or `DESKPULSE_DISABLE_OLLAMA=1`.

To keep agents running across reboots, install them as services (systemd on Linux, LaunchDaemon on
macOS, Task Scheduler / a service wrapper on Windows).

## 3. Reach it from your phone

- **On the same LAN:** open `http://<hub-address>:8790` in your phone's browser.
- **Over the internet with Tailscale:** install Tailscale on the hub machine and your phone, then
  open `http://<tailscale-ip-or-magicdns-name>:8790`. Traffic is encrypted end to end by Tailscale;
  no port forwarding or public exposure is required.
- **Public internet:** put the hub behind a reverse proxy with TLS (Caddy, nginx, Tailscale Funnel,
  etc.). The app uses same-origin `/api` and `/ws`, so a simple proxy that forwards everything works.

### Install as a PWA

- **iPhone (Safari):** open the URL → **Share** → **Add to Home Screen**. Then open it from the home
  screen and enable notifications in Settings for push alerts.
- **Android / desktop:** use the in-app **Install** button (Settings → Install DeskPulse) or the
  browser's install prompt.

## 4. Configure cost estimates (optional)

To turn measured tokens into a cost estimate, set per-million-token prices, for example:

```bash
DESKPULSE_PRICE_INPUT_PER_MTOK=3
DESKPULSE_PRICE_OUTPUT_PER_MTOK=15
```

Costs are labelled **estimated** in the UI. Leave them blank to show tokens only.

## 5. Supply allowance data (optional)

Some providers do not expose subscription allowance programmatically. DeskPulse reads an optional
`allowances.json` from the agent's state directory (`~/.deskpulse/allowances.json`) and reports it.
Each entry looks like:

```json
[
  {
    "provider": "claude-code",
    "label": "Claude weekly limit",
    "usedPercent": 42,
    "resetsAt": "2026-12-14T00:00:00Z",
    "windowLabel": "weekly",
    "confidence": "estimated",
    "source": "manually recorded"
  }
]
```

## Troubleshooting

- **Hub won't start / port in use:** change `DESKPULSE_PORT`.
- **Agents show offline:** confirm the agent can reach `DESKPULSE_HUB_URL` and that the clocks on
  both machines are roughly in sync (heartbeat expiry is time-based).
- **No notifications on iPhone:** the PWA must be installed (Add to Home Screen); push is delivered
  through the installed app.
- **Reset everything:** stop the hub and delete the database file pointed to by `DESKPULSE_DB`.