import { spawn } from "node:child_process";

export interface ShellRunOptions {
  /** Canonical working directory inside an allowed root. */
  cwd: string;
  timeoutMs: number;
  /** Maximum bytes kept per stream before the process is killed. */
  maxOutputBytes: number;
  signal?: AbortSignal;
}

export interface ShellRunResult {
  type: "shell";
  command: string;
  cwd: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  aborted: boolean;
  truncated: boolean;
}

/**
 * Runs one shell command with a minimal environment.
 *
 * PATH is forwarded, and DISPLAY is forwarded when detected at startup so
 * GUI applications launched from the shell (e.g. firefox) can connect to
 * the X server. Provider keys, vault entries and unrelated process secrets
 * are not exposed to the child. Output is bounded; reaching the limit
 * kills the process instead of buffering arbitrary output.
 */
export function runShellCommand(command: string, options: ShellRunOptions): Promise<ShellRunResult> {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timedOut = false;
    let aborted = false;
    let truncated = false;
    let settled = false;

    const child = spawn("/bin/sh", ["-c", command], {
      cwd: options.cwd,
      env: {
        PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
        // Forward DISPLAY so GUI applications launched from shell_run
        // (e.g. firefox) can connect to the X server detected at startup.
        ...(process.env.DISPLAY ? { DISPLAY: process.env.DISPLAY } : {}),
      },
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32",
    });

    const finish = (error?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      if (error) {
        reject(error);
        return;
      }
      resolve({
        type: "shell",
        command,
        cwd: options.cwd,
        exitCode: exitCode,
        signal: exitSignal,
        stdout,
        stderr,
        timedOut,
        aborted,
        truncated,
      });
    };

    const kill = (): void => {
      if (!child.killed) {
        // Kill the whole process group so grandchildren do not keep pipes open.
        if (process.platform !== "win32" && child.pid !== undefined) {
          try {
            process.kill(-child.pid, "SIGKILL");
            return;
          } catch {
            // fall back to killing the direct child
          }
        }
        child.kill("SIGKILL");
      }
    };

    const append = (stream: "stdout" | "stderr", chunk: Buffer): void => {
      const limit = options.maxOutputBytes;
      const used = stream === "stdout" ? stdoutBytes : stderrBytes;
      const remaining = Math.max(0, limit - used);
      if (chunk.length > remaining) {
        truncated = true;
        kill();
      }
      const slice = remaining > 0 ? chunk.subarray(0, remaining) : Buffer.alloc(0);
      if (stream === "stdout") {
        stdout += slice.toString("utf8");
        stdoutBytes += slice.length;
      } else {
        stderr += slice.toString("utf8");
        stderrBytes += slice.length;
      }
    };

    const onAbort = (): void => {
      aborted = true;
      kill();
    };

    let exitCode: number | null = null;
    let exitSignal: NodeJS.Signals | null = null;

    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, options.timeoutMs);

    child.stdout?.on("data", (chunk: Buffer) => append("stdout", chunk));
    child.stderr?.on("data", (chunk: Buffer) => append("stderr", chunk));
    child.on("error", (error) => finish(error));
    child.on("close", (code, signal) => {
      exitCode = code;
      exitSignal = signal;
      finish();
    });
    options.signal?.addEventListener("abort", onAbort, { once: true });
    if (options.signal?.aborted) onAbort();
  });
}

/** Minimal environment allowlist used by shell_run. */
export const SHELL_ENV_ALLOWLIST = Object.freeze(["PATH", "DISPLAY"]);
