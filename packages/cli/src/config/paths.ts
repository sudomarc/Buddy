import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Directory that holds BUDDY configuration and credentials.
 *
 * `BUDDY_CONFIG_DIR` wins so a user (or a test) can keep a separate profile.
 * Otherwise the XDG base directory is used, falling back to `~/.config/buddy`.
 */
export function configDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.BUDDY_CONFIG_DIR?.trim();
  if (override) return override;
  const xdg = env.XDG_CONFIG_HOME?.trim();
  if (xdg) return join(xdg, "buddy");
  return join(homedir(), ".config", "buddy");
}

/** Non-secret settings: active provider, active model, custom provider endpoints. */
export function configPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(configDir(env), "config.json");
}

/** Saved provider credentials. The file is written with owner-only permissions. */
export function authPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(configDir(env), "auth.json");
}
