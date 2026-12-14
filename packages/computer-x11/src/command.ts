import { spawn } from "node:child_process";

export interface CommandOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Text written to the child's stdin, then EOF. */
  input?: string;
  /** Maximum combined stdout/stderr size before the child is killed. */
  maxOutputBytes?: number;
  allowNonZeroExit?: boolean;
  env?: NodeJS.ProcessEnv;
}

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
}

export interface CommandRunner {
  run(command: string, args: readonly string[], options?: CommandOptions): Promise<CommandResult>;
}

/** A native command failed. The message never includes argument values. */
export class CommandError extends Error {
  override readonly name: string = "CommandError";

  constructor(
    readonly command: string,
    readonly exitCode: number | null,
    readonly timedOut: boolean,
    readonly aborted: boolean,
    readonly stderr: string,
    message: string,
  ) {
    super(message);
  }
}

export class CommandNotFoundError extends CommandError {
  override readonly name: string = "CommandNotFoundError";

  constructor(command: string) {
    super(
      command,
      null,
      false,
      false,
      "",
      `Required command '${command}' was not found on PATH. Install it and retry.`,
    );
  }
}

const defaultTimeoutMs = 10_000;
const defaultMaxOutputBytes = 1_048_576;
const maxReportedStderrBytes = 2_048;

/**
 * Runs native commands without a shell. Arguments are passed as discrete
 * values, output is bounded, and the child is killed on timeout or abort.
 */
export class SpawnCommandRunner implements CommandRunner {
  run(command: string, args: readonly string[], options: CommandOptions = {}): Promise<CommandResult> {
    const signal = options.signal;
    if (signal?.aborted) return Promise.reject(abortReason(signal));

    const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
    const maxOutputBytes = options.maxOutputBytes ?? defaultMaxOutputBytes;
    const env = options.env ?? process.env;

    return new Promise<CommandResult>((resolve, reject) => {
      let settled = false;
      let timedOut = false;
      let aborted = false;
      let outputLimitExceeded = false;
      let stdout = "";
      let stderr = "";
      let outputBytes = 0;

      const child = spawn(command, [...args], {
        env,
        shell: false,
        stdio: ["pipe", "pipe", "pipe"],
      });

      const cleanup = (): void => {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", onAbort);
      };
      const finish = (error: Error | undefined, result?: CommandResult): void => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) reject(error);
        else resolve(result as CommandResult);
      };
      const kill = (): void => {
        try {
          child.kill("SIGKILL");
        } catch {
          // The process may already have exited.
        }
      };
      const onAbort = (): void => {
        aborted = true;
        kill();
      };
      const timeout = setTimeout(() => {
        timedOut = true;
        kill();
      }, timeoutMs);

      signal?.addEventListener("abort", onAbort, { once: true });

      const append = (chunk: Buffer, stream: "stdout" | "stderr"): void => {
        outputBytes += chunk.length;
        if (outputBytes > maxOutputBytes) {
          outputLimitExceeded = true;
          kill();
          return;
        }
        if (stream === "stdout") stdout += chunk.toString("utf8");
        else stderr += chunk.toString("utf8");
      };

      child.stdout.on("data", (chunk: Buffer) => append(chunk, "stdout"));
      child.stderr.on("data", (chunk: Buffer) => append(chunk, "stderr"));
      // A child that exits before reading stdin must not emit an unhandled error.
      child.stdin.on("error", () => undefined);

      child.on("error", (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") finish(new CommandNotFoundError(command));
        else finish(new CommandError(command, null, timedOut, aborted, "", `Failed to run '${command}'.`));
      });

      child.on("close", (exitCode, exitSignal) => {
        if (aborted) {
          finish(abortReason(signal as AbortSignal));
          return;
        }
        if (timedOut) {
          finish(new CommandError(
            command,
            exitCode,
            true,
            false,
            truncate(stderr),
            `Command '${command}' timed out after ${timeoutMs} ms.`,
          ));
          return;
        }
        if (outputLimitExceeded) {
          finish(new CommandError(
            command,
            exitCode,
            false,
            false,
            "",
            `Command '${command}' exceeded the output limit.`,
          ));
          return;
        }
        if (exitCode !== 0 && options.allowNonZeroExit !== true) {
          finish(new CommandError(
            command,
            exitCode,
            false,
            false,
            truncate(stderr),
            `Command '${command}' exited with code ${exitCode ?? "unknown"}.`,
          ));
          return;
        }
        finish(undefined, { stdout, stderr, exitCode, signal: exitSignal });
      });

      child.stdin.end(options.input ?? "");
    });
  }
}

export function abortReason(signal: AbortSignal): Error {
  const reason = signal.reason;
  if (reason instanceof Error) return reason;
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

function truncate(value: string): string {
  if (Buffer.byteLength(value, "utf8") <= maxReportedStderrBytes) return value;
  return Buffer.from(value, "utf8").subarray(0, maxReportedStderrBytes).toString("utf8");
}
