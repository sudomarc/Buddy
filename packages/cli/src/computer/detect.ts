import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";

export interface X11HostDetection {
  available: boolean;
  reason?: string;
  missing?: string[];
}

const REQUIRED_BINARIES = ["xdotool", "wmctrl", "scrot", "yad"] as const;

export function isWaylandSession(env: NodeJS.ProcessEnv): boolean {
  return env.XDG_SESSION_TYPE?.toLowerCase() === "wayland" || Boolean(env.WAYLAND_DISPLAY);
}

export function hasX11Display(env: NodeJS.ProcessEnv): boolean {
  return typeof env.DISPLAY === "string" && env.DISPLAY.trim().length > 0;
}

export function missingBinaries(names: readonly string[], env: NodeJS.ProcessEnv): string[] {
  const pathValue = env.PATH ?? "";
  const dirs = pathValue.split(delimiter).filter((entry) => entry.length > 0);
  return names.filter((name) => !isExecutableOnPath(name, dirs));
}

function isExecutableOnPath(name: string, dirs: string[]): boolean {
  for (const dir of dirs) {
    const candidate = join(dir, name);
    try {
      accessSync(candidate, constants.X_OK);
      return true;
    } catch {
      // continue searching
    }
  }
  return false;
}

/**
 * Detects whether the local host can plausibly run the X11 computer controller.
 *
 * This is a lightweight, side-effect-free check used for UX and consent gating.
 * The real X11ComputerController.create() probe remains the final authority.
 */
export function detectX11ComputerHost(env: NodeJS.ProcessEnv): X11HostDetection {
  if (isWaylandSession(env)) {
    return { available: false, reason: "Wayland session detected (X11 adapter required)." };
  }
  if (!hasX11Display(env)) {
    return { available: false, reason: "No X11 DISPLAY detected." };
  }
  const missing = missingBinaries(REQUIRED_BINARIES, env);
  if (missing.length > 0) {
    return {
      available: false,
      reason: "Missing X11 control binaries: " + missing.join(", ") + ".",
      missing,
    };
  }
  return { available: true };
}
