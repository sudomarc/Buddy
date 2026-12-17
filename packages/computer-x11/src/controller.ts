import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  COMPUTER_KEY_NAMES,
  COMPUTER_MAX_CHORD_LENGTH,
  COMPUTER_MAX_COORDINATE,
  COMPUTER_MAX_REGION_SIZE,
  COMPUTER_MAX_SCROLL_DELTA,
  COMPUTER_MAX_TEXT_LENGTH,
  type ComputerController,
  type ComputerMouseButton,
  type ComputerPoint,
  type ComputerScreenCapture,
  type ComputerScreenRegion,
  type ComputerWindow,
  type ToolContext,
} from "@buddy/core";
import {
  abortReason,
  CommandNotFoundError,
  SpawnCommandRunner,
  type CommandOptions,
  type CommandResult,
  type CommandRunner,
} from "./command.js";
import { parseDisplayGeometry, readPngDimensions, type DisplayBounds } from "./display.js";
import { resolveDisplay } from "./display-detection.js";
import {
  X11AuthorizationError,
  X11BoundsError,
  X11CaptureError,
  X11EmergencyStopError,
  X11FocusError,
  X11UnavailableError,
  X11WindowNotFoundError,
} from "./errors.js";
import {
  createDefaultActivityIndicator,
  type ActivityIndicator,
} from "./indicator.js";
import {
  applicationName,
  parseActiveWindowId,
  parseWindowId,
  parseWindowList,
  type NativeWindow,
} from "./windows.js";

export interface X11ComputerControllerOptions {
  runner?: CommandRunner;
  indicator?: ActivityIndicator;
  env?: NodeJS.ProcessEnv;
  commandTimeoutMs?: number;
  captureTimeoutMs?: number;
  /** How long the visible control indicator stays after the last action. Zero disables the idle timer. */
  idleIndicatorTimeoutMs?: number;
  tempDirectory?: string;
  maxCaptureBytes?: number;
  /** Opt in to XWayland-only control in a Wayland session. Native Wayland windows remain out of scope. */
  allowXWayland?: boolean;
  /** Forced DISPLAY value. When omitted, env.DISPLAY is used, then /tmp/.X11-unix is scanned automatically. */
  display?: string;
}

const allowedKeys = new Set(COMPUTER_KEY_NAMES);
const maxScrollNotches = 100;
const defaultCommandTimeoutMs = 10_000;
const defaultCaptureTimeoutMs = 20_000;
const defaultIdleIndicatorTimeoutMs = 15_000;
const defaultMaxCaptureBytes = 64 * 1024 * 1024;

const keyMap = new Map<string, string>([
  ["CTRL", "ctrl"],
  ["ALT", "alt"],
  ["SHIFT", "shift"],
  ["META", "super"],
  ["ENTER", "Return"],
  ["TAB", "Tab"],
  ["ESC", "Escape"],
  ["SPACE", "space"],
  ["BACKSPACE", "BackSpace"],
  ["DELETE", "Delete"],
  ["HOME", "Home"],
  ["END", "End"],
  ["PAGEUP", "Prior"],
  ["PAGEDOWN", "Next"],
  ["ARROWUP", "Up"],
  ["ARROWDOWN", "Down"],
  ["ARROWLEFT", "Left"],
  ["ARROWRIGHT", "Right"],
]);

/**
 * First native ComputerController implementation. It drives an X11 session
 * through xdotool, wmctrl and scrot, and requires a visible stop indicator.
 *
 * The controller serializes actions, enforces real display and window bounds,
 * propagates cancellation to child processes, and latches after an emergency
 * stop until reset() is called explicitly.
 */
export class X11ComputerController implements ComputerController {
  static async create(options: X11ComputerControllerOptions = {}): Promise<X11ComputerController> {
    const runner = options.runner ?? new SpawnCommandRunner();
    const env = options.env ?? process.env;
    const resolution = await resolveDisplay({ env, runner, display: options.display });

    let effectiveEnv: NodeJS.ProcessEnv;
    if (resolution.display) {
      effectiveEnv = { ...env, DISPLAY: resolution.display };
    } else if (resolution.authorization) {
      throw new X11AuthorizationError(resolution.authorization.display, resolution.authorization.suggestedCommand);
    } else {
      throw new X11UnavailableError("No X11 display found; native mouse and keyboard control is disabled.");
    }

    const controller = new X11ComputerController(runner, effectiveEnv, options);
    await controller.probe();
    return controller;
  }

  private readonly runner: CommandRunner;
  private readonly env: NodeJS.ProcessEnv;
  private readonly commandTimeoutMs: number;
  private readonly captureTimeoutMs: number;
  private readonly idleIndicatorTimeoutMs: number;
  private readonly tempDirectory: string;
  private readonly maxCaptureBytes: number;
  private readonly allowXWayland: boolean;

  private indicator: ActivityIndicator | null;
  private stopController = new AbortController();
  private stopped = false;
  private queue: Promise<unknown> = Promise.resolve();
  private pressedButton: number | null = null;
  private indicatorShown = false;
  private indicatorShowPromise: Promise<void> | null = null;
  private indicatorHidePromise: Promise<void> | null = null;
  private indicatorHideTimer: ReturnType<typeof setTimeout> | null = null;

  private constructor(runner: CommandRunner, env: NodeJS.ProcessEnv, options: X11ComputerControllerOptions) {
    this.runner = runner;
    this.env = env;
    this.indicator = options.indicator ?? null;
    this.commandTimeoutMs = options.commandTimeoutMs ?? defaultCommandTimeoutMs;
    this.captureTimeoutMs = options.captureTimeoutMs ?? defaultCaptureTimeoutMs;
    this.idleIndicatorTimeoutMs = options.idleIndicatorTimeoutMs ?? defaultIdleIndicatorTimeoutMs;
    this.tempDirectory = options.tempDirectory ?? tmpdir();
    this.maxCaptureBytes = options.maxCaptureBytes ?? defaultMaxCaptureBytes;
    this.allowXWayland = options.allowXWayland ?? false;
  }

  get isStopped(): boolean {
    return this.stopped;
  }

  async captureScreen(region: ComputerScreenRegion | undefined, context: ToolContext): Promise<ComputerScreenCapture> {
    const requested = region === undefined ? undefined : validateRegion(region);
    return this.withActivity(context, async (signal) => {
      const bounds = await this.displayBounds(signal);
      if (requested) assertRegionInBounds(requested, bounds);
      return this.capture(requested, signal);
    });
  }

  async movePointer(point: ComputerPoint, context: ToolContext): Promise<void> {
    const requested = validatePoint(point);
    return this.withActivity(context, async (signal) => {
      const bounds = await this.displayBounds(signal);
      assertPointInBounds(requested, bounds);
      await this.run("xdotool", [
        "mousemove", String(requested.x), String(requested.y), "sleep", "0.03",
      ], { signal, timeoutMs: 5_000 });
    });
  }

  async clickPointer(button: ComputerMouseButton, clickCount: 1 | 2, context: ToolContext): Promise<void> {
    const requestedButton = validateButton(button);
    if (clickCount !== 1 && clickCount !== 2) throw new TypeError("clickCount must be 1 or 2.");
    return this.withActivity(context, async (signal) => {
      await this.displayBounds(signal);
      await this.run("xdotool", [
        "click", "--delay", "120", "--repeat", String(clickCount), String(buttonNumber(requestedButton)),
      ], { signal, timeoutMs: 5_000 });
    });
  }

  async dragPointer(
    from: ComputerPoint,
    to: ComputerPoint,
    button: ComputerMouseButton,
    context: ToolContext,
  ): Promise<void> {
    const start = validatePoint(from);
    const end = validatePoint(to);
    const requestedButton = validateButton(button);
    return this.withActivity(context, async (signal) => {
      const bounds = await this.displayBounds(signal);
      assertPointInBounds(start, bounds);
      assertPointInBounds(end, bounds);
      const number = buttonNumber(requestedButton);
      this.pressedButton = number;
      try {
        await this.run("xdotool", [
          "mousemove", String(start.x), String(start.y), "sleep", "0.03",
          "mousedown", String(number),
          "mousemove", String(end.x), String(end.y), "sleep", "0.05",
          "mouseup", String(number),
        ], { signal, timeoutMs: 5_000 });
        this.pressedButton = null;
      } finally {
        if (this.pressedButton === number) await this.releasePointerButton();
      }
    });
  }

  async scrollPointer(deltaX: number, deltaY: number, context: ToolContext): Promise<void> {
    const horizontal = validateScrollDelta(deltaX, "deltaX");
    const vertical = validateScrollDelta(deltaY, "deltaY");
    if (horizontal === 0 && vertical === 0) throw new TypeError("At least one scroll delta must be non-zero.");
    return this.withActivity(context, async (signal) => {
      await this.displayBounds(signal);
      const args: string[] = [];
      const verticalNotches = toNotches(vertical);
      if (verticalNotches !== 0) {
        // Positive deltaY scrolls down (wheel button 5); negative scrolls up (4).
        args.push(
          "click", "--delay", "12", "--repeat", String(Math.abs(verticalNotches)),
          verticalNotches > 0 ? "5" : "4",
        );
      }
      const horizontalNotches = toNotches(horizontal);
      if (horizontalNotches !== 0) {
        // Positive deltaX scrolls right (wheel button 7); negative scrolls left (6).
        args.push(
          "click", "--delay", "12", "--repeat", String(Math.abs(horizontalNotches)),
          horizontalNotches > 0 ? "7" : "6",
        );
      }
      await this.run("xdotool", args, { signal, timeoutMs: 10_000 });
    });
  }

  async typeText(text: string, context: ToolContext): Promise<void> {
    const requested = validateText(text);
    return this.withActivity(context, async (signal) => {
      await this.displayBounds(signal);
      const timeoutMs = Math.min(120_000, Math.max(10_000, requested.length * 10 + 5_000));
      await this.run("xdotool", [
        "type", "--clearmodifiers", "--delay", "5", "--file", "-",
      ], { signal, timeoutMs, input: requested, maxOutputBytes: 65_536 });
    });
  }

  async pressKeys(keys: string[], context: ToolContext): Promise<void> {
    const requested = validateKeys(keys);
    return this.withActivity(context, async (signal) => {
      await this.displayBounds(signal);
      await this.run("xdotool", [
        "key", "--clearmodifiers", "--delay", "12", requested.map(xdotoolKeyName).join("+"),
      ], { signal, timeoutMs: 5_000 });
    });
  }

  async listWindows(context: ToolContext): Promise<ComputerWindow[]> {
    return this.withActivity(context, async (signal) => {
      const [windows, active] = await Promise.all([
        this.readWindows(signal),
        this.readActiveWindowId(signal),
      ]);
      return windows.map((window) => ({
        id: window.id,
        title: window.title,
        application: applicationName(window.className),
        focused: active === window.numericId,
      }));
    });
  }

  async focusWindow(windowId: string, context: ToolContext): Promise<void> {
    const numericId = parseWindowId(windowId);
    return this.withActivity(context, async (signal) => {
      const windows = await this.readWindows(signal);
      const target = windows.find((window) => window.numericId === numericId);
      if (!target) throw new X11WindowNotFoundError("The requested window is not currently available.");
      const active = await this.readActiveWindowId(signal);
      if (active === numericId) return;
      await this.run("wmctrl", ["-i", "-a", target.id], { signal, timeoutMs: 5_000 });
      await this.waitForFocus(numericId, signal);
    });
  }

  /** Abort in-flight work and latch the controller until reset(). */
  stop(reason = "Emergency stop requested."): void {
    if (this.stopped) return;
    this.stopped = true;
    this.stopController.abort(new X11EmergencyStopError(reason));
    if (this.indicatorHideTimer !== null) {
      clearTimeout(this.indicatorHideTimer);
      this.indicatorHideTimer = null;
    }
    void this.hideIndicator().catch(() => undefined);
    void this.releasePointerButton();
  }

  /** Re-enable control after an explicit user reset. */
  reset(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.stopController = new AbortController();
  }

  async dispose(): Promise<void> {
    this.stop("The computer controller was disposed.");
    await this.queue.catch(() => undefined);
    await this.hideIndicator();
    await this.releasePointerButton();
  }

  private async probe(): Promise<void> {
    if (!this.env.DISPLAY) {
      throw new X11UnavailableError("DISPLAY is not set. Native computer control requires an X11 session.");
    }
    if (this.env.XDG_SESSION_TYPE?.toLowerCase() === "wayland" && !this.allowXWayland) {
      throw new X11UnavailableError(
        "This adapter supports X11 sessions. Wayland sessions can only control XWayland clients; pass allowXWayland to opt in explicitly.",
      );
    }

    await this.probeCommand("xdotool", ["getdisplaygeometry"]);
    await this.probeCommand("wmctrl", ["--version"]);
    await this.probeCommand("scrot", ["--help"]);

    try {
      const info = await this.runner.run("xdpyinfo", [], {
        env: this.env,
        timeoutMs: 5_000,
        maxOutputBytes: 2_000_000,
      });
      if (!/\bXTEST\b/.test(info.stdout)) {
        throw new X11UnavailableError(
          "The X server does not expose the XTEST extension required for native input synthesis.",
        );
      }
    } catch (error) {
      if (!(error instanceof CommandNotFoundError)) throw error;
      // xdpyinfo is optional here; an action will fail clearly if XTEST is absent.
    }

    const bounds = await this.displayBounds(undefined);
    if (!this.indicator) {
      this.indicator = await createDefaultActivityIndicator(this.runner, this.env, bounds);
    }
  }

  private async probeCommand(command: string, args: readonly string[]): Promise<void> {
    try {
      await this.runner.run(command, args, {
        env: this.env,
        timeoutMs: 5_000,
        maxOutputBytes: 262_144,
      });
    } catch (error) {
      if (error instanceof CommandNotFoundError) throw new X11UnavailableError(error.message);
      throw error;
    }
  }

  private run(
    command: string,
    args: readonly string[],
    options: {
      signal?: AbortSignal;
      timeoutMs?: number;
      input?: string;
      allowNonZeroExit?: boolean;
      maxOutputBytes?: number;
    } = {},
  ): Promise<CommandResult> {
    const commandOptions: CommandOptions = {
      env: this.env,
      timeoutMs: options.timeoutMs ?? this.commandTimeoutMs,
    };
    if (options.signal !== undefined) commandOptions.signal = options.signal;
    if (options.input !== undefined) commandOptions.input = options.input;
    if (options.allowNonZeroExit !== undefined) commandOptions.allowNonZeroExit = options.allowNonZeroExit;
    if (options.maxOutputBytes !== undefined) commandOptions.maxOutputBytes = options.maxOutputBytes;
    return this.runner.run(command, args, commandOptions);
  }

  private async displayBounds(signal: AbortSignal | undefined): Promise<DisplayBounds> {
    const options: { signal?: AbortSignal; timeoutMs: number } = { timeoutMs: 5_000 };
    if (signal !== undefined) options.signal = signal;
    const result = await this.run("xdotool", ["getdisplaygeometry"], options);
    return parseDisplayGeometry(result.stdout);
  }

  private async capture(
    region: ComputerScreenRegion | undefined,
    signal: AbortSignal,
  ): Promise<ComputerScreenCapture> {
    await fs.mkdir(this.tempDirectory, { recursive: true, mode: 0o700 });
    const directory = await fs.mkdtemp(join(this.tempDirectory, "buddy-x11-"));
    const file = join(directory, "capture.png");
    try {
      const args = ["--silent", "--overwrite"];
      if (region) args.push("-a", `${region.x},${region.y},${region.width},${region.height}`);
      args.push("--file", file);
      await this.run("scrot", args, { signal, timeoutMs: this.captureTimeoutMs });
      await fs.chmod(file, 0o600);
      const stat = await fs.stat(file);
      if (stat.size > this.maxCaptureBytes) {
        throw new X11CaptureError("The screen capture exceeds the maximum supported size.");
      }
      const buffer = await fs.readFile(file);
      const dimensions = readPngDimensions(buffer);
      if (region && (dimensions.width !== region.width || dimensions.height !== region.height)) {
        throw new X11CaptureError("The screen capture dimensions did not match the requested region.");
      }
      return {
        id: `x11-${randomUUID()}`,
        width: dimensions.width,
        height: dimensions.height,
        mimeType: "image/png",
        base64: buffer.toString("base64"),
        capturedAt: new Date().toISOString(),
      };
    } finally {
      await fs.rm(directory, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async readWindows(signal: AbortSignal): Promise<NativeWindow[]> {
    const result = await this.run("wmctrl", ["-l", "-p", "-G", "-x"], {
      signal,
      timeoutMs: 5_000,
      maxOutputBytes: 2_000_000,
    });
    return parseWindowList(result.stdout);
  }

  private async readActiveWindowId(signal: AbortSignal): Promise<number | undefined> {
    try {
      const result = await this.run("xdotool", ["getactivewindow"], {
        signal,
        timeoutMs: 3_000,
        allowNonZeroExit: true,
      });
      return parseActiveWindowId(result.stdout);
    } catch (error) {
      if (signal.aborted) throw abortReason(signal);
      return undefined;
    }
  }

  private async waitForFocus(numericId: number, signal: AbortSignal): Promise<void> {
    const deadline = Date.now() + 1_000;
    while (Date.now() < deadline) {
      if (signal.aborted) throw abortReason(signal);
      const active = await this.readActiveWindowId(signal);
      if (active === numericId) return;
      await delay(25);
    }
    throw new X11FocusError("The window manager did not focus the requested window.");
  }

  private withActivity<T>(
    context: ToolContext,
    action: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    return this.enqueue(async () => {
      const operation = this.createOperationSignal(context);
      try {
        await this.beginActivity();
        if (operation.signal.aborted) throw abortReason(operation.signal);
        return await action(operation.signal);
      } finally {
        operation.cleanup();
        this.endActivity();
      }
    });
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  private createOperationSignal(context: ToolContext): { signal: AbortSignal; cleanup: () => void } {
    if (this.stopped) {
      throw new X11EmergencyStopError("Emergency stop is active. Reset the controller before continuing.");
    }
    if (context.signal?.aborted) throw abortReason(context.signal);

    const controller = new AbortController();
    const stopSignal = this.stopController.signal;
    const onStop = (): void => controller.abort(new X11EmergencyStopError("Emergency stop requested."));
    const onContextAbort = (): void => controller.abort(abortReason(context.signal as AbortSignal));
    stopSignal.addEventListener("abort", onStop, { once: true });
    context.signal?.addEventListener("abort", onContextAbort, { once: true });
    return {
      signal: controller.signal,
      cleanup: () => {
        stopSignal.removeEventListener("abort", onStop);
        context.signal?.removeEventListener("abort", onContextAbort);
      },
    };
  }

  private async beginActivity(): Promise<void> {
    if (this.idleIndicatorTimeoutMs <= 0) return;
    if (this.indicatorHideTimer !== null) {
      clearTimeout(this.indicatorHideTimer);
      this.indicatorHideTimer = null;
    }
    if (this.indicatorHidePromise) {
      try {
        await this.indicatorHidePromise;
      } catch {
        // A failed hide must not block a new action.
      }
    }
    if (this.indicatorShown) return;
    if (!this.indicator) throw new X11UnavailableError("No visible activity indicator is configured.");
    if (!this.indicatorShowPromise) {
      this.indicatorShowPromise = this.indicator.show(() => {
        this.stop("Stop requested from the Buddy control indicator.");
      }).then(() => {
        this.indicatorShown = true;
      }).finally(() => {
        this.indicatorShowPromise = null;
      });
    }
    await this.indicatorShowPromise;
  }

  private endActivity(): void {
    if (this.stopped || this.idleIndicatorTimeoutMs <= 0) return;
    if (this.indicatorHideTimer !== null) clearTimeout(this.indicatorHideTimer);
    this.indicatorHideTimer = setTimeout(() => {
      this.indicatorHideTimer = null;
      void this.hideIndicator().catch(() => undefined);
    }, this.idleIndicatorTimeoutMs);
    this.indicatorHideTimer.unref?.();
  }

  private hideIndicator(): Promise<void> {
    if (this.indicatorHidePromise) return this.indicatorHidePromise;
    this.indicatorHidePromise = this.performHideIndicator().finally(() => {
      this.indicatorHidePromise = null;
    });
    return this.indicatorHidePromise;
  }

  private async performHideIndicator(): Promise<void> {
    if (this.indicatorHideTimer !== null) {
      clearTimeout(this.indicatorHideTimer);
      this.indicatorHideTimer = null;
    }
    if (this.indicatorShowPromise) {
      try {
        await this.indicatorShowPromise;
      } catch {
        // The indicator never became visible.
      }
    }
    if (!this.indicatorShown || !this.indicator) return;
    this.indicatorShown = false;
    await this.indicator.hide().catch(() => undefined);
  }

  private async releasePointerButton(): Promise<void> {
    const button = this.pressedButton;
    if (button === null) return;
    this.pressedButton = null;
    try {
      await this.runner.run("xdotool", ["mouseup", String(button)], {
        env: this.env,
        timeoutMs: 2_000,
      });
    } catch {
      // Best-effort release after cancellation or a failed drag.
    }
  }
}

function validatePoint(value: ComputerPoint): ComputerPoint {
  const input = asObject(value, "point");
  onlyKeys(input, ["x", "y"], "point");
  const x = coordinate(input.x, "point.x");
  const y = coordinate(input.y, "point.y");
  if (x > COMPUTER_MAX_COORDINATE || y > COMPUTER_MAX_COORDINATE) {
    throw new RangeError(`point coordinates must be between 0 and ${COMPUTER_MAX_COORDINATE}.`);
  }
  return { x, y };
}

function validateRegion(value: ComputerScreenRegion): ComputerScreenRegion {
  const input = asObject(value, "region");
  onlyKeys(input, ["x", "y", "width", "height"], "region");
  const x = coordinate(input.x, "region.x");
  const y = coordinate(input.y, "region.y");
  const width = coordinate(input.width, "region.width");
  const height = coordinate(input.height, "region.height");
  if (width < 1 || height < 1 || width > COMPUTER_MAX_REGION_SIZE || height > COMPUTER_MAX_REGION_SIZE) {
    throw new RangeError(`region width and height must be between 1 and ${COMPUTER_MAX_REGION_SIZE} pixels.`);
  }
  if (x + width - 1 > COMPUTER_MAX_COORDINATE || y + height - 1 > COMPUTER_MAX_COORDINATE) {
    throw new RangeError("region extends beyond the supported screen coordinate range.");
  }
  return { x, y, width, height };
}

function validateButton(value: ComputerMouseButton): ComputerMouseButton {
  if (value !== "left" && value !== "middle" && value !== "right") {
    throw new TypeError("button must be left, middle or right.");
  }
  return value;
}

function validateScrollDelta(value: number, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > COMPUTER_MAX_SCROLL_DELTA) {
    throw new RangeError(`${label} is outside the supported range.`);
  }
  return value;
}

function validateText(value: string): string {
  if (
    typeof value !== "string"
    || value.length < 1
    || value.length > COMPUTER_MAX_TEXT_LENGTH
    || value.includes("\u0000")
  ) {
    throw new TypeError(
      `text must be a non-empty string of at most ${COMPUTER_MAX_TEXT_LENGTH} characters without NUL bytes.`,
    );
  }
  return value;
}

function validateKeys(value: string[]): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > COMPUTER_MAX_CHORD_LENGTH) {
    throw new TypeError(`keys must contain between 1 and ${COMPUTER_MAX_CHORD_LENGTH} key names.`);
  }
  const keys = value.map((item) => {
    if (typeof item !== "string" || !allowedKeys.has(item.toUpperCase())) {
      throw new TypeError("Unsupported key name.");
    }
    return item.toUpperCase();
  });
  if (new Set(keys).size !== keys.length) throw new TypeError("A key chord cannot contain duplicate keys.");
  return keys;
}

function xdotoolKeyName(key: string): string {
  const mapped = keyMap.get(key);
  if (mapped) return mapped;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(key)) return key;
  if (/^[A-Z0-9]$/.test(key)) return key.toLowerCase();
  throw new TypeError("Unsupported key name.");
}

const scrollPixelsPerNotch = 120;

function toNotches(value: number): number {
  if (value === 0) return 0;
  const notches = Math.round(Math.abs(value) / scrollPixelsPerNotch);
  return Math.sign(value) * Math.min(maxScrollNotches, Math.max(1, notches));
}

function buttonNumber(button: ComputerMouseButton): number {
  if (button === "left") return 1;
  if (button === "middle") return 2;
  return 3;
}

function assertPointInBounds(point: ComputerPoint, bounds: DisplayBounds): void {
  if (point.x >= bounds.width || point.y >= bounds.height) {
    throw new X11BoundsError(
      `Point (${point.x}, ${point.y}) is outside the ${bounds.width}x${bounds.height} display.`,
    );
  }
}

function assertRegionInBounds(region: ComputerScreenRegion, bounds: DisplayBounds): void {
  if (region.x + region.width > bounds.width || region.y + region.height > bounds.height) {
    throw new X11BoundsError(
      `Region ${region.x},${region.y} ${region.width}x${region.height} is outside the ${bounds.width}x${bounds.height} display.`,
    );
  }
}

function asObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function onlyKeys(value: Record<string, unknown>, allowed: string[], label: string): void {
  const extra = Object.keys(value).filter((key) => !allowed.includes(key));
  if (extra.length) throw new TypeError(`${label} contains unsupported field(s): ${extra.join(", ")}.`);
}

function coordinate(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer.`);
  }
  return value;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}
