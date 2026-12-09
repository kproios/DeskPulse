/**
 * Ollama / local-model source.
 *
 * Probes the local Ollama server and reports each model currently loaded in
 * memory as a session. Ollama does not expose cumulative token usage or
 * subscription allowances, so those stay unavailable rather than invented.
 */

import type {
  AgentSource,
  DiscoveredEvent,
  DiscoveredSession,
  ScanContext,
  ScanResult,
} from "./types.js";

interface OllamaModel {
  name?: string;
  model?: string;
  expires_at?: string;
  size_vram?: number;
  details?: { family?: string; parameter_size?: string };
}

interface OllamaPsResponse {
  models?: OllamaModel[];
}

export class OllamaSource implements AgentSource {
  readonly name = "ollama";
  readonly providers = ["ollama"] as const;

  constructor(private readonly baseUrl: string) {}

  async scan(ctx: ScanContext): Promise<ScanResult> {
    const sessions: DiscoveredSession[] = [];
    const events: DiscoveredEvent[] = [];
    try {
      const res = await fetch(`${this.baseUrl}/api/ps`, {
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) return { sessions, events };
      const data = (await res.json()) as OllamaPsResponse;
      const models = data.models ?? [];
      for (const m of models) {
        const name = m.name ?? m.model;
        if (!name) continue;
        const sessionId = `ollama:${name}`;
        sessions.push({
          sessionId,
          provider: "ollama",
          nativeId: name,
          title: name,
          projectName: "Local model",
          currentTask: `Model loaded in memory (${describeModel(m)})`,
          state: "working",
          stateConfidence: "estimated",
          lastActivityAt: new Date(ctx.now).toISOString(),
          // Ollama exposes no cumulative token counters over this API.
          usage: undefined,
          discoverer: "api",
        });
      }
    } catch {
      // Ollama not running or not reachable; report nothing.
    }
    return { sessions, events };
  }
}

function describeModel(m: OllamaModel): string {
  const bits: string[] = [];
  if (m.details?.family) bits.push(m.details.family);
  if (m.details?.parameter_size) bits.push(m.details.parameter_size);
  return bits.join(" · ");
}