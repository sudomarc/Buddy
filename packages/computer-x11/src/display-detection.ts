import { promises as fs } from "node:fs";
import { join } from "node:path";

import {
  CommandError,
  CommandNotFoundError,
  type CommandRunner,
} from "./command.js";
import { X11AuthorizationError } from "./errors.js";

const X11_UNIX_DIR = "/tmp/.X11-unix";
/** Long enough to detect a live server, short enough not to block startup. */
const SOCKET_TIMEOUT_MS = 2000;
const GET_MOUSE_LOCATION_ARGS = ["getmouselocation"];

interface X11Socket {
  number: number;
  path: string;
}

export interface DisplayResolution {
  /** The DISPLAY value to use, or null when no usable display was found. */
  display: string | null;
  /** Present when a socket exists but the server rejects the connection. */
  authorization?: {
    display: string;
    /** Command the user may run (never executed by this library). */
    suggestedCommand: string;
  };
}

/**
 * Resolves the X11 DISPLAY to use for native computer control.
 *
 * Resolution order:
 * 1. An explicit `display` option, or `env.DISPLAY`, is used as-is.
 * 2. Otherwise `/tmp/.X11-unix/X*` is scanned and each socket is tested
 *    with `xdotool getmouselocation` using a short timeout. The first
 *    usable socket wins.
 * 3. When no usable display is found, `display` is null.
 *
 * Authorization failures are never executed automatically: they are
 * reported through `authorization` so the caller can suggest `xhost ...`
 * and wait for the user's explicit consent.
 */
export async function resolveDisplay({
  env,
  runner,
  display,
  x11UnixDir = X11_UNIX_DIR,
}: {
  env: NodeJS.ProcessEnv;
  runner: CommandRunner;
  /** Forced DISPLAY value. When omitted, env.DISPLAY is used, then the socket scan. */
  display?: string;
  /** Directory scanned for X11 sockets (default /tmp/.X11-unix). Tests can override it. */
  x11UnixDir?: string;
}): Promise<DisplayResolution> {
  const explicit = (display ?? env.DISPLAY)?.trim();
  if (explicit) {
    return { display: explicit };
  }

  const sockets = await listX11Sockets(x11UnixDir);
  for (const socket of sockets) {
    const candidate = `:${socket.number}`;
    const testEnv = { ...env, DISPLAY: candidate };
    try {
      await runner.run("xdotool", GET_MOUSE_LOCATION_ARGS, {
        env: testEnv,
        timeoutMs: SOCKET_TIMEOUT_MS,
        maxOutputBytes: 1_024,
      });
      return { display: candidate };
    } catch (error) {
      if (error instanceof CommandNotFoundError) {
        // xdotool is missing: no socket can be validated, keep scanning.
        continue;
      }
      if (isAuthorizationFailure(error)) {
        return {
          display: null,
          authorization: {
            display: candidate,
            suggestedCommand: `xhost +si:localuser:${env.USER ?? "unknown"}`,
          },
        };
      }
      // Any other failure (no server, timeout, ...) tries the next socket.
    }
  }

  return { display: null };
}

async function listX11Sockets(x11UnixDir: string = X11_UNIX_DIR): Promise<X11Socket[]> {
  let entries: string[];
  try {
    entries = await fs.readdir(x11UnixDir);
  } catch {
    return [];
  }

  const sockets: X11Socket[] = [];
  for (const entry of entries) {
    const match = /^X(\d+)$/.exec(entry);
    if (match) {
      sockets.push({
        number: Number.parseInt(match[1] ?? "", 10),
        path: join(x11UnixDir, entry),
      });
    }
  }
  sockets.sort((a, b) => a.number - b.number);
  return sockets;
}

/** True when the X server refused the connection for authorization reasons. */
function isAuthorizationFailure(error: unknown): boolean {
  if (!(error instanceof CommandError)) return false;
  const text = (error.stderr + " " + error.message).toLowerCase();
  return /rejected|authentication|authorization|cookie|no protocol specified|invalid mit-magic-cookie/.test(text);
}
