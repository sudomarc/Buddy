import { createHash } from "node:crypto";
import { join } from "node:path";
import { configDir } from "./config/paths.js";
import { describeTarget, redact, type ComputerActionRecord } from "./computer/guard.js";

const CAPABILITY_TOOL_NAMES = new Set([
  "fs_write",
  "fs_delete",
  "shell_run",
  "web_fetch",
]);

/** Tool calls whose approval and outcome must be journaled locally. */
export function isAuditedTool(name: string): boolean {
  return name.startsWith("computer_") || CAPABILITY_TOOL_NAMES.has(name);
}

export function toolActionsLogPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(configDir(env), "tool-actions.log");
}

function shortHash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

/**
 * Describes a tool call for the journal without persisting secrets.
 *
 * File contents, shell command text and URL query strings are never written.
 * Only a length and a short hash identify the input.
 */
export function describeAuditedTarget(tool: string, args: Record<string, unknown>): string {
  if (tool.startsWith("computer_")) return describeTarget(tool, args);
  if (tool === "fs_write") {
    return JSON.stringify({ path: typeof args.path === "string" ? args.path : "?", contentHidden: true });
  }
  if (tool === "fs_delete") {
    return JSON.stringify({ path: typeof args.path === "string" ? args.path : "?", recursive: args.recursive === true });
  }
  if (tool === "shell_run") {
    const command = typeof args.command === "string" ? args.command : "";
    const cwd = typeof args.cwd === "string" ? args.cwd : ".";
    return `command(length=${command.length}, sha256=${shortHash(command)}) cwd=${cwd}`;
  }
  if (tool === "web_fetch") {
    const raw = typeof args.url === "string" ? args.url : "";
    try {
      const url = new URL(raw);
      return `url(host=${url.host}, path=${url.pathname}, sha256=${shortHash(raw)})`;
    } catch {
      return `url(length=${raw.length}, sha256=${shortHash(raw)})`;
    }
  }
  return JSON.stringify(args).slice(0, 200);
}

export interface JournalLike {
  record(entry: ComputerActionRecord): Promise<void>;
}

export async function recordAuditedDecision(
  journal: JournalLike | undefined,
  tool: string,
  args: Record<string, unknown>,
  approved: boolean,
): Promise<void> {
  if (!journal) return;
  try {
    await journal.record({
      timestamp: new Date().toISOString(),
      tool,
      target: describeAuditedTarget(tool, args),
      reason: approved ? "user approval" : "user denial",
      decision: approved ? "approved" : "denied",
      outcome: "not-run",
    });
  } catch {
    // A logging failure must not change the approval outcome.
  }
}

export async function recordAuditedOutcome(
  journal: JournalLike | undefined,
  tool: string,
  args: Record<string, unknown>,
  outcome: "ok" | "error",
  error?: unknown,
): Promise<void> {
  if (!journal) return;
  const message = error instanceof Error ? error.message : error === undefined ? undefined : String(error);
  try {
    await journal.record({
      timestamp: new Date().toISOString(),
      tool,
      target: describeAuditedTarget(tool, args),
      reason: "executed after approval",
      decision: "executed",
      outcome,
      ...(message === undefined ? {} : { error: redact(message) }),
    });
  } catch {
    // Logging must never turn a successful action into a failure.
  }
}
