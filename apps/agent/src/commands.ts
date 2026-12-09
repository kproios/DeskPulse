/**
 * Remote command execution.
 *
 * The hub queues commands (instruction / approve / deny / resume / interrupt);
 * the agent turns each into a shell command using a per-provider template and
 * reports the outcome. Templates are configurable so DeskPulse can drive
 * whatever CLI a given agent exposes.
 */

import { spawn } from "node:child_process";
import type { Command } from "@deskpulse/protocol";
import type { AgentConfig } from "./config.js";

export interface CommandOutcome {
  status: Command["status"];
  result?: string;
  error?: string;
}

function providerFromSession(sessionId: string): string {
  const idx = sessionId.indexOf(":");
  return idx > 0 ? sessionId.slice(0, idx) : "generic";
}

function nativeIdFromSession(sessionId: string): string {
  const idx = sessionId.indexOf(":");
  return idx > 0 ? sessionId.slice(idx + 1) : sessionId;
}

function renderTemplate(
  template: string,
  cmd: Command,
): string {
  const payload = (cmd.payload ?? {}) as Record<string, unknown>;
  const instruction = String(payload.instruction ?? payload.text ?? payload.message ?? "");
  const replacements: Record<string, string> = {
    "{{instruction}}": instruction,
    "{{nativeId}}": nativeIdFromSession(cmd.sessionId),
    "{{sessionId}}": cmd.sessionId,
    "{{action}}": cmd.type,
    "{{cwd}}": String(payload.cwd ?? ""),
  };
  let out = template;
  for (const [key, value] of Object.entries(replacements)) {
    out = out.split(key).join(value);
  }
  return out;
}

function runShell(command: string, cwd?: string, timeoutMs = 120_000): Promise<CommandOutcome> {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(command, {
        shell: true,
        cwd: cwd && cwd.length > 0 ? cwd : undefined,
        windowsHide: true,
        timeout: timeoutMs,
        env: { ...process.env, DESKPULSE_COMMAND: "1" },
      });
    } catch (err) {
      resolve({ status: "failed", error: String(err) });
      return;
    }
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => {
      stdout += d.toString();
      if (stdout.length > 20_000) stdout = stdout.slice(-20_000);
    });
    child.stderr?.on("data", (d) => {
      stderr += d.toString();
      if (stderr.length > 20_000) stderr = stderr.slice(-20_000);
    });
    child.on("error", (err) => resolve({ status: "failed", error: String(err) }));
    child.on("close", (code) => {
      if (code === 0) {
        resolve({ status: "done", result: stdout.trim() || stderr.trim() || "ok" });
      } else {
        resolve({
          status: "failed",
          error: `exit code ${code}${stderr.trim() ? `: ${stderr.trim().slice(-500)}` : ""}`,
        });
      }
    });
  });
}

export async function executeCommand(cmd: Command, config: AgentConfig): Promise<CommandOutcome> {
  if (cmd.type === "approve" || cmd.type === "deny" || cmd.type === "interrupt") {
    // These require provider-specific integrations; only run if a template
    // explicitly handles them.
    const provider = providerFromSession(cmd.sessionId);
    const template = config.commandTemplates[provider];
    if (!template || !template.includes("{{action}}")) {
      return { status: "unsupported", error: `No handler configured for "${cmd.type}".` };
    }
  }

  const provider = providerFromSession(cmd.sessionId);
  const template = config.commandTemplates[provider];
  if (!template || template.trim() === "") {
    return { status: "unsupported", error: `No command template configured for "${provider}".` };
  }

  const payload = (cmd.payload ?? {}) as Record<string, unknown>;
  if (cmd.type === "instruction" && !String(payload.instruction ?? payload.text ?? payload.message ?? "").trim()) {
    return { status: "failed", error: "Instruction text is empty." };
  }

  const rendered = renderTemplate(template, cmd);
  return runShell(rendered, typeof payload.cwd === "string" ? payload.cwd : undefined);
}