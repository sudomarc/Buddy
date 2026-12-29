import { createHash } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { configDir } from "../config/paths.js";

export interface ComputerInputAuditMetadata {
  textLength?: number;
  textSha256?: string;
  keyCount?: number;
}

export interface ComputerActionRecord {
  timestamp: string;
  tool: string;
  /** Non-sensitive description of the target, e.g. coordinates or window id. Never typed text. */
  target: string;
  reason: string;
  /** approved/denied: user answer to a confirmation. executed: reached the native controller. stopped: refused by the global stop. */
  decision: "approved" | "denied" | "executed" | "stopped";
  outcome: "ok" | "error" | "not-run";
  error?: string;
}

export function computerLogPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(configDir(env), "computer-actions.log");
}

/**
 * Describes a tool call for the audit log without exposing sensitive input.
 * Typed text and key presses are reduced to a length and a short hash.
 */
export function describeTarget(
  tool: string,
  args: Record<string, unknown>,
  audit?: ComputerInputAuditMetadata,
): string {
  if (tool === "computer_type_text" && typeof args.text === "string") {
    const length = audit?.textLength ?? args.text.length;
    const hash = audit?.textSha256 ?? sha256Short(args.text);
    return `text(length=${length}, sha256=${hash})`;
  }
  if (tool === "computer_press_keys" && Array.isArray(args.keys)) {
    return `keys(count=${audit?.keyCount ?? args.keys.length})`;
  }
  return JSON.stringify(args).slice(0, 200);
}

function sha256Short(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

/** Appends one JSON line per computer action. Callers journal intent before acting and fail closed if this throws. */
export class ComputerActionLog {
  constructor(private readonly path: string) {}

  async record(entry: ComputerActionRecord): Promise<void> {
    const safe: ComputerActionRecord = { ...entry, error: entry.error === undefined ? undefined : redact(entry.error) };
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
    await appendFile(this.path, JSON.stringify(safe) + "\n", { mode: 0o600 });
  }
}

/** Removes obvious secret-looking fragments from error text before it reaches the log. */
export function redact(text: string): string {
  return text
    .replace(/(nvapi-|sk-|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|AIza|glpat-|hf_)[A-Za-z0-9_-]{6,}/g, "[redacted]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/(password|passwd|token|secret|api[_-]?key)\s*[:=]\s*\S+/gi, "$1=[redacted]")
    .slice(0, 500);
}

/**
 * Latched global stop. Once triggered, every subsequent computer action is refused
 * until reset() is called explicitly. Holders can subscribe to abort running work.
 */
export class GlobalStop {
  private stopped = false;
  private readonly listeners = new Set<(reason: string) => void>();

  get isStopped(): boolean {
    return this.stopped;
  }

  trigger(reason: string): void {
    if (this.stopped) return;
    this.stopped = true;
    for (const listener of this.listeners) listener(reason);
  }

  reset(): void {
    this.stopped = false;
  }

  onStop(listener: (reason: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Throws if the stop is latched. Call before every computer action. */
  assertRunning(): void {
    if (this.stopped) throw new Error("Computer control is stopped. Use /computer resume to re-enable it.");
  }
}
