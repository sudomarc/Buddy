import { spawn, type ChildProcess } from "node:child_process";
import type { CommandRunner } from "./command.js";
import type { DisplayBounds } from "./display.js";
import { X11UnavailableError } from "./errors.js";

/**
 * A visible indication that Buddy can control the desktop. The indicator must
 * stay above other windows and expose an immediate stop control.
 */
export interface ActivityIndicator {
  readonly name: string;
  show(onStop: () => void): Promise<void>;
  hide(): Promise<void>;
}

/**
 * Used when the embedding application renders its own visible control banner
 * and emergency-stop button. It must not be used as a silent production default.
 */
export class HeadlessActivityIndicator implements ActivityIndicator {
  readonly name = "headless";

  async show(): Promise<void> {
    // The embedding application owns the visible indicator.
  }

  async hide(): Promise<void> {
    // Nothing to hide.
  }
}

abstract class ProcessActivityIndicator implements ActivityIndicator {
  abstract readonly name: string;
  protected readonly env: NodeJS.ProcessEnv;

  private current: { child: ChildProcess; exited: Promise<void> } | null = null;
  private stopCallback: (() => void) | null = null;
  private hiding = false;
  private disposed = false;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.env = env;
  }

  protected abstract command(): { command: string; args: readonly string[] };

  async show(onStop: () => void): Promise<void> {
    if (this.disposed) throw new Error("This activity indicator has been disposed.");
    if (this.current) {
      this.stopCallback = onStop;
      return;
    }
    this.hiding = false;
    this.stopCallback = onStop;

    const { command, args } = this.command();
    const child = spawn(command, [...args], {
      env: this.env,
      shell: false,
      stdio: ["ignore", "ignore", "ignore"],
    });
    let resolveExit: () => void = () => undefined;
    const exited = new Promise<void>((resolve) => {
      resolveExit = resolve;
    });
    const current = { child, exited };
    this.current = current;

    const handleExit = (): void => {
      if (this.current !== current) return;
      this.current = null;
      resolveExit();
      const callback = this.stopCallback;
      this.stopCallback = null;
      if (!this.hiding && !this.disposed) callback?.();
    };
    child.once("exit", handleExit);
    child.once("error", handleExit);

    await new Promise<void>((resolve, reject) => {
      const cleanup = (): void => {
        child.removeListener("spawn", onSpawn);
        child.removeListener("error", onError);
      };
      const onSpawn = (): void => {
        cleanup();
        resolve();
      };
      const onError = (error: Error): void => {
        cleanup();
        reject(error);
      };
      child.once("spawn", onSpawn);
      child.once("error", onError);
    });
  }

  async hide(): Promise<void> {
    this.hiding = true;
    const current = this.current;
    this.stopCallback = null;
    if (!current) {
      this.hiding = false;
      return;
    }

    current.child.kill("SIGTERM");
    await Promise.race([current.exited, delay(1_500)]);
    if (this.current === current && current.child.exitCode === null) {
      current.child.kill("SIGKILL");
      await Promise.race([current.exited, delay(500)]);
    }
    if (this.current === current) this.current = null;
    this.hiding = false;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    await this.hide();
  }
}

export interface YadActivityIndicatorOptions {
  env?: NodeJS.ProcessEnv;
  bounds?: DisplayBounds;
  width?: number;
  height?: number;
}

/**
 * Non-focus-stealing always-on-top banner with a Stop button. Preferred on X11
 * systems that provide yad.
 */
export class YadActivityIndicator extends ProcessActivityIndicator {
  readonly name = "yad";
  private readonly bounds: DisplayBounds;
  private readonly width: number;
  private readonly height: number;

  constructor(options: YadActivityIndicatorOptions = {}) {
    super(options.env);
    this.bounds = options.bounds ?? { width: 1280, height: 800 };
    this.width = options.width ?? 360;
    this.height = options.height ?? 96;
  }

  protected override command(): { command: string; args: readonly string[] } {
    const x = Math.max(10, this.bounds.width - this.width - 20);
    return {
      command: "yad",
      args: [
        "--title=Buddy is controlling this computer",
        "--text=Buddy is controlling this computer.\nClick Stop to take back control.",
        "--text-align=left",
        "--button=Stop:0",
        "--no-focus",
        "--on-top",
        "--skip-taskbar",
        "--undecorated",
        "--sticky",
        "--borders=1",
        "--fixed",
        "--no-escape",
        `--geometry=${this.width}x${this.height}+${x}+20`,
      ],
    };
  }
}

export async function createDefaultActivityIndicator(
  runner: CommandRunner,
  env: NodeJS.ProcessEnv,
  bounds: DisplayBounds,
): Promise<ActivityIndicator> {
  if (await commandAvailable(runner, env, "yad", ["--help"])) {
    return new YadActivityIndicator({ env, bounds });
  }
  throw new X11UnavailableError(
    "No visible X11 control indicator is available. Install yad, or provide an ActivityIndicator implemented by the desktop application.",
  );
}

async function commandAvailable(
  runner: CommandRunner,
  env: NodeJS.ProcessEnv,
  command: string,
  args: readonly string[],
): Promise<boolean> {
  try {
    await runner.run(command, args, {
      env,
      timeoutMs: 3_000,
      maxOutputBytes: 262_144,
      allowNonZeroExit: true,
    });
    return true;
  } catch {
    // A missing or unusable indicator binary is not fatal here.
    return false;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}
