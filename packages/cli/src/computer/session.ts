import type { ComputerSession } from "../tui/commands.js";
import { ComputerActionLog, GlobalStop, describeTarget, type ComputerActionRecord } from "./guard.js";
import type { GuardedComputerController } from "./controller.js";
import type { ComputerMode } from "./mode.js";

/**
 * Builds the runtime session behind /computer, /stop and /resume.
 *
 * `halt` latches the shared stop, stops the native controller (aborting in-flight
 * OS actions) and aborts every running turn through `abortTurns`.
 */
export function createComputerSession(
  mode: ComputerMode,
  stop: GlobalStop,
  guarded: GuardedComputerController,
  log: ComputerActionLog,
  abortTurns: (reason: string) => void,
): ComputerSession {
  const session: ComputerSession = {
    mode,
    controller: guarded,
    stop,
    halt(reason: string): void {
      stop.trigger(reason);
      guarded.stop();
      void log.record({
        timestamp: new Date().toISOString(),
        tool: "computer_control",
        target: "session",
        reason,
        decision: "stopped",
        outcome: "not-run",
      }).catch(() => undefined);
      abortTurns(reason);
    },
    resume(): void {
      guarded.reset();
      void log.record({
        timestamp: new Date().toISOString(),
        tool: "computer_control",
        target: "session",
        reason: "user resume",
        decision: "approved",
        outcome: "ok",
      }).catch(() => undefined);
    },
    async audit(entry): Promise<void> {
      const record: ComputerActionRecord = {
        timestamp: new Date().toISOString(),
        tool: entry.tool,
        target: describeTarget(entry.tool, entry.args, entry.audit),
        reason: "user approval",
        decision: entry.decision,
        outcome: "not-run",
      };
      try {
        await log.record(record);
      } catch {
        // A logging failure must not change the approval outcome.
      }
    },
  };
  return session;
}
