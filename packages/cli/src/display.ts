import { promises as fs } from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";

const X11_UNIX_DIR = "/tmp/.X11-unix";
/** Long enough to detect a live server, short enough not to block startup. */
const SOCKET_TIMEOUT_MS = 2000;

/**
 * Resolves the X11 DISPLAY for the CLI process.
 *
 * Resolution order:
 * 1. `env.DISPLAY` is used as-is when defined and non-empty.
 * 2. Otherwise `x11UnixDir` (default `/tmp/.X11-unix`) is scanned for
 *    `X*` sockets and each socket is tested with `xdotool getmouselocation`
 *    using a short timeout. The first usable socket wins.
 *
 * When a usable display is found, `env.DISPLAY` is set so every
 * sub-process (including `shell_run`) inherits it automatically.
 */
export async function resolveDisplayForCli({
  env,
  x11UnixDir = X11_UNIX_DIR,
}: {
  env: NodeJS.ProcessEnv;
  /** Directory scanned for X11 sockets. Defaults to /tmp/.X11-unix. Tests can override it. */
  x11UnixDir?: string;
}): Promise<string | undefined> {
  if (typeof env.DISPLAY === "string" && env.DISPLAY.trim().length > 0) {
    return env.DISPLAY.trim();
  }

  let entries: string[];
  try {
    entries = await fs.readdir(x11UnixDir);
  } catch {
    return undefined;
  }

  const sockets = entries
    .filter((entry) => /^X\d+$/.test(entry))
    .sort()
    .map((entry) => ({ number: Number.parseInt(entry.slice(1), 10), path: join(x11UnixDir, entry) }));

  for (const socket of sockets) {
    const candidate = `:${socket.number}`;
    if (await testX11Socket(candidate, env.PATH ?? "")) {
      env.DISPLAY = candidate;
      return candidate;
    }
  }

  return undefined;
}

function testX11Socket(display: string, pathEnv: string): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { child.kill("SIGKILL"); } catch { undefined }
        resolve(false);
      }
    }, SOCKET_TIMEOUT_MS);

    const child = spawn("xdotool", ["getmouselocation"], {
      env: { PATH: pathEnv, DISPLAY: display },
      stdio: ["ignore", "ignore", "ignore"],
    });

    child.on("close", (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(code === 0);
    });
    child.on("error", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(false);
    });
  });
}
