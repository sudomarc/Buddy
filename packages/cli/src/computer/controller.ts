import type {
  ComputerController,
  ComputerMouseButton,
  ComputerPoint,
  ComputerScreenRegion,
  ToolContext,
} from "@buddy/core";
import { ComputerActionLog, GlobalStop, describeTarget, redact, type ComputerActionRecord } from "./guard.js";

/**
 * Wraps a native controller so every action passes the global stop check and is
 * journaled, including refusals. Tool-level permission is enforced by PermissionPolicy
 * before these methods run; this layer is the last barrier before OS input.
 */
export class GuardedComputerController implements ComputerController {
  constructor(
    private readonly inner: ComputerController,
    private readonly latch: GlobalStop,
    private readonly log: ComputerActionLog,
  ) {}

  captureScreen(region: ComputerScreenRegion | undefined, context: ToolContext) {
    return this.run("computer_capture_screen", region ? describeRegion(region) : "full-screen", context, () =>
      this.inner.captureScreen(region, context));
  }

  movePointer(point: ComputerPoint, context: ToolContext) {
    return this.run("computer_move_pointer", describePoint(point), context, () => this.inner.movePointer(point, context));
  }

  clickPointer(button: ComputerMouseButton, clickCount: 1 | 2, context: ToolContext) {
    return this.run("computer_click_pointer", `button=${button},count=${clickCount}`, context, () =>
      this.inner.clickPointer(button, clickCount, context));
  }

  dragPointer(from: ComputerPoint, to: ComputerPoint, button: ComputerMouseButton, context: ToolContext) {
    return this.run("computer_drag_pointer", `${describePoint(from)}->${describePoint(to)} button=${button}`, context, () =>
      this.inner.dragPointer(from, to, button, context));
  }

  scrollPointer(deltaX: number, deltaY: number, context: ToolContext) {
    return this.run("computer_scroll_pointer", `dx=${deltaX},dy=${deltaY}`, context, () =>
      this.inner.scrollPointer(deltaX, deltaY, context));
  }

  typeText(text: string, context: ToolContext) {
    return this.run("computer_type_text", describeTarget("computer_type_text", { text }), context, () =>
      this.inner.typeText(text, context));
  }

  pressKeys(keys: string[], context: ToolContext) {
    return this.run("computer_press_keys", describeTarget("computer_press_keys", { keys }), context, () =>
      this.inner.pressKeys(keys, context));
  }

  listWindows(context: ToolContext) {
    return this.run("computer_list_windows", "desktop", context, () => this.inner.listWindows(context));
  }

  focusWindow(windowId: string, context: ToolContext) {
    return this.run("computer_focus_window", "window=" + redact(windowId).slice(0, 128), context, () =>
      this.inner.focusWindow(windowId, context));
  }

  /** Aborts native work in flight and keeps refusing actions until reset(). */
  stop(): void {
    this.latch.trigger("Computer control stopped.");
    this.inner.stop();
  }

  reset(): void {
    this.latch.reset();
    this.inner.reset();
  }

  private async run<T>(tool: string, target: string, context: ToolContext, action: () => Promise<T>): Promise<T> {
    const base = { timestamp: new Date().toISOString(), tool, target, reason: "tool call" };
    if (this.latch.isStopped || context.signal?.aborted) {
      await this.record({ ...base, decision: "stopped", outcome: "not-run", error: "Global stop is active." });
      throw new Error("Computer control is stopped. Use /computer resume to re-enable it.");
    }
    // Journal the intent first and fail closed: consent was given on the
    // promise that every action is journaled, so an unwritable journal
    // must stop the action instead of letting it run unrecorded.
    try {
      await this.log.record({ ...base, decision: "executed", outcome: "not-run", reason: "tool call journaled before execution" });
    } catch {
      throw new Error("Computer action refused: the local action journal could not be written.");
    }
    try {
      const result = await action();
      await this.record({ ...base, decision: "executed", outcome: "ok" });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.record({ ...base, decision: "executed", outcome: "error", error: message });
      throw error;
    }
  }

  private async record(entry: ComputerActionRecord): Promise<void> {
    try {
      await this.log.record(entry);
    } catch {
      // The action outcome is still reported to the caller; a log failure must not hide it.
    }
  }
}

function describePoint(point: ComputerPoint): string {
  return `(${point.x},${point.y})`;
}

function describeRegion(region: ComputerScreenRegion): string {
  return `${region.x},${region.y} ${region.width}x${region.height}`;
}
