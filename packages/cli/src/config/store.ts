import type { ModelCapability } from "@buddy/core";
import { chmod, mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { authPath, configPath } from "./paths.js";
import { isComputerMode, type ComputerMode } from "../computer/mode.js";

/** A configuration or credential file that exists but cannot be used as written. */
export class ConfigError extends Error {
  override readonly name = "ConfigError";
}

/** A user-defined provider endpoint. */
export interface CustomProvider {
  label?: string;
  baseUrl: string;
  /** Explicit capabilities declared by the operator for each exact model id. */
  modelCapabilities?: Record<string, ModelCapability[]>;
}

/** Non-secret settings. This file never contains a credential. */
export interface ComputerConsent {
  status: "granted" | "denied";
  decidedAt: string;
  version: 1;
  scope: "x11-local";
}

export interface BuddyConfig {
  version: 1;
  /** Global permission posture for filesystem, shell and web capabilities. */
  autonomy?: "autonome" | "demande";
  /** Identifier of the active provider. */
  provider?: string;
  /** Model identifier of the active model, without a provider prefix. */
  model?: string;
  /** User-defined or overridden provider endpoints, keyed by provider id. */
  providers?: Record<string, CustomProvider>;
  /** Native desktop control settings. Absent means no explicit consent/mode yet. */
  computer?: { mode: ComputerMode; consent?: ComputerConsent };
  /**
   * Set when a legacy `custom` provider pointed at NVIDIA and was migrated to
   * the official `nvidia` provider, until any `custom` credential in the OS
   * vault has been migrated (or confirmed absent). Persisted on purpose: the
   * vault may be locked on the first launch after the upgrade.
   */
  pendingCredentialMigration?: "custom-to-nvidia";
  /** Transient migration messages for the current launch. Never persisted. */
  migrationNotices?: string[];
}

/** One saved provider credential. */
export interface StoredAccount {
  providerId: string;
  label: string;
  type: "api-key";
  /** The secret itself. It is never printed and never leaves this store. */
  key: string;
  createdAt: string;
  updatedAt: string;
}

/** The credential store. Written with owner-only permissions. */
export interface AuthStore {
  version: 1;
  accounts: Record<string, StoredAccount>;
}

const AUTH_FILE_MODE = 0o600;
const CONFIG_FILE_MODE = 0o644;
const CONFIG_DIR_MODE = 0o700;

export const NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1";

function isNvidiaEndpoint(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl);
    return url.hostname === "integrate.api.nvidia.com"
      && (url.pathname === "/v1" || url.pathname === "/v1/");
  } catch {
    return false;
  }
}

/**
 * Retires the legacy `custom` provider.
 *
 * A `custom` entry pointing at NVIDIA becomes the official `nvidia`
 * provider, keeping the model and declared capabilities, and flags the
 * credential for migration in the vault. A `custom` entry pointing anywhere
 * else is preserved in the file (never silently dropped) but is no longer
 * selectable: the active provider returns to unconfigured with a clear
 * notice, and any `custom` credential stays intact in the vault.
 */
export function migrateLegacyCustomProvider(config: BuddyConfig): { config: BuddyConfig; changed: boolean } {
  const notices: string[] = [...(config.migrationNotices ?? [])];
  const legacy = config.providers?.custom;
  let changed = false;
  const next: BuddyConfig = { ...config };

  if (legacy && isNvidiaEndpoint(legacy.baseUrl)) {
    const providers = { ...(next.providers ?? {}) };
    const existing = providers.nvidia;
    providers.nvidia = {
      baseUrl: existing?.baseUrl ?? NVIDIA_BASE_URL,
      ...(existing?.label ? { label: existing.label } : {}),
      ...((legacy.modelCapabilities || existing?.modelCapabilities)
        ? { modelCapabilities: { ...(legacy.modelCapabilities ?? {}), ...(existing?.modelCapabilities ?? {}) } }
        : {}),
    };
    delete providers.custom;
    next.providers = providers;
    if (next.provider === "custom") next.provider = "nvidia";
    next.pendingCredentialMigration = "custom-to-nvidia";
    notices.push("Ancien provider « custom » migré vers le provider officiel NVIDIA (modèle conservé).");
    changed = true;
  } else if (legacy) {
    if (next.provider === "custom") {
      delete next.provider;
      delete next.model;
      changed = true;
    }
    notices.push(
      `L'ancien provider « custom » (${legacy.baseUrl}) a été retiré : aucun provider n'est sélectionné. `
      + "Son entrée est conservée dans config.json et son credential éventuel reste intact dans le coffre ; "
      + "choisis un provider officiel avec /connect ou 'buddy auth login'.",
    );
  } else if (next.provider === "custom") {
    delete next.provider;
    delete next.model;
    notices.push("L'ancien provider « custom » a été retiré : aucun provider n'est sélectionné. Choisis-en un avec /connect ou 'buddy auth login'.");
    changed = true;
  }

  if (notices.length > 0) next.migrationNotices = notices;
  return { config: next, changed };
}

export async function readConfig(env: NodeJS.ProcessEnv = process.env): Promise<BuddyConfig> {
  const path = configPath(env);
  const raw = await readOptional(path);
  if (raw === undefined) return { version: 1 };
  const { config, changed } = migrateLegacyCustomProvider(validateConfig(parseJson(raw, path), path));
  if (changed) {
    // Persist the migration so the next launch starts clean. A read-only
    // config directory must not break startup: the in-memory config is
    // already migrated for this session.
    await writeConfig(config, env).catch(() => undefined);
  }
  return config;
}

export async function writeConfig(config: BuddyConfig, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  await writeJsonFile(configPath(env), validateConfig(config, configPath(env)), CONFIG_FILE_MODE);
}

export async function readAuth(env: NodeJS.ProcessEnv = process.env): Promise<AuthStore> {
  const path = authPath(env);
  const raw = await readOptional(path);
  if (raw === undefined) return { version: 1, accounts: {} };
  return validateAuth(parseJson(raw, path), path);
}

export async function writeAuth(auth: AuthStore, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  await writeJsonFile(authPath(env), validateAuth(auth, authPath(env)), AUTH_FILE_MODE);
}

/** Saves or replaces the credential for one provider. */
export async function saveAccount(
  account: StoredAccount,
  env: NodeJS.ProcessEnv = process.env,
): Promise<AuthStore> {
  const auth = await readAuth(env);
  auth.accounts[account.providerId] = account;
  await writeAuth(auth, env);
  return auth;
}

/** Removes the credential for one provider. Returns false when there was none. */
export async function removeAccount(providerId: string, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const auth = await readAuth(env);
  if (!(providerId in auth.accounts)) return false;
  delete auth.accounts[providerId];
  await writeAuth(auth, env);
  return true;
}

/** Removes the credential file when no credential is stored any more. */
export async function clearAuth(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  try {
    await unlink(authPath(env));
  } catch (error) {
    if (!isNotFound(error)) {
      throw new ConfigError(`Could not remove the credential file: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

/** Permission bits of the credential file, or undefined when it does not exist. */
export async function authFileMode(env: NodeJS.ProcessEnv = process.env): Promise<number | undefined> {
  try {
    const info = await stat(authPath(env));
    return info.mode & 0o777;
  } catch {
    return undefined;
  }
}

async function readOptional(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isNotFound(error)) return undefined;
    throw new ConfigError(`Could not read '${path}': ${error instanceof Error ? error.message : String(error)}`);
  }
}

function isNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ENOENT";
}

function parseJson(raw: string, path: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch (error) {
    throw new ConfigError(
      `'${path}' is not valid JSON: ${error instanceof Error ? error.message : String(error)}. `
      + "Fix or remove the file, then run BUDDY again.",
    );
  }
}

function validateConfig(value: unknown, path: string): BuddyConfig {
  if (!isRecord(value)) throw new ConfigError(`'${path}' must contain a JSON object.`);
  const version = value.version ?? 1;
  if (version !== 1) throw new ConfigError(`'${path}' has an unsupported version '${String(version)}'.`);

  const config: BuddyConfig = { version: 1 };
  if (value.autonomy !== undefined) {
    if (value.autonomy !== "autonome" && value.autonomy !== "demande") {
      throw new ConfigError(`'${path}' has an invalid 'autonomy' value; use autonome or demande.`);
    }
    config.autonomy = value.autonomy;
  }
  if (value.provider !== undefined) {
    if (typeof value.provider !== "string" || value.provider.trim().length === 0) {
      throw new ConfigError(`'${path}' has an invalid 'provider' value.`);
    }
    config.provider = value.provider.trim();
  }
  if (value.model !== undefined) {
    if (typeof value.model !== "string" || value.model.trim().length === 0) {
      throw new ConfigError(`'${path}' has an invalid 'model' value.`);
    }
    config.model = value.model.trim();
  }
  if (value.providers !== undefined) {
    if (!isRecord(value.providers)) throw new ConfigError(`'${path}' has an invalid 'providers' value.`);
    const providers: Record<string, CustomProvider> = {};
    for (const [id, entry] of Object.entries(value.providers)) {
      if (!isRecord(entry)) throw new ConfigError(`'${path}' has an invalid provider entry '${id}'.`);
      if (typeof entry.baseUrl !== "string" || entry.baseUrl.trim().length === 0) {
        throw new ConfigError(`'${path}' provider '${id}' has no baseUrl.`);
      }
      const provider: CustomProvider = { baseUrl: entry.baseUrl.trim() };
      if (entry.label !== undefined) {
        if (typeof entry.label !== "string") throw new ConfigError(`'${path}' provider '${id}' has an invalid label.`);
        provider.label = entry.label;
      }
      if (entry.modelCapabilities !== undefined) {
        if (!isRecord(entry.modelCapabilities)) {
          throw new ConfigError(path + " provider " + id + " has invalid modelCapabilities.");
        }
        const allowed = new Set<ModelCapability>(["chat", "tool-calling", "vision", "audio-input", "audio-output", "streaming"]);
        const capabilities: Record<string, ModelCapability[]> = {};
        for (const [modelId, values] of Object.entries(entry.modelCapabilities)) {
          if (!modelId.trim() || !Array.isArray(values) || values.length === 0
            || values.some((value) => typeof value !== "string" || !allowed.has(value as ModelCapability))) {
            throw new ConfigError(path + " provider " + id + " has invalid capabilities for model " + modelId + ".");
          }
          capabilities[modelId] = [...new Set(values as ModelCapability[])];
        }
        provider.modelCapabilities = capabilities;
      }
      providers[id] = provider;
    }
    config.providers = providers;
  }
  if (value.computer !== undefined) {
    if (!isRecord(value.computer) || !isComputerMode(value.computer.mode)) {
      throw new ConfigError(`'${path}' has an invalid 'computer.mode' value; use libre, demande or observation.`);
    }
    const computer: { mode: ComputerMode; consent?: { status: "granted" | "denied"; decidedAt: string; version: 1; scope: "x11-local" } } = {
      mode: value.computer.mode,
    };
    if (value.computer.consent !== undefined) {
      const consent = value.computer.consent;
      if (!isRecord(consent)
        || (consent.status !== "granted" && consent.status !== "denied")
        || typeof consent.decidedAt !== "string" || consent.decidedAt.trim().length === 0
        || consent.version !== 1
        || consent.scope !== "x11-local") {
        throw new ConfigError(`'${path}' has an invalid 'computer.consent' value.`);
      }
      computer.consent = {
        status: consent.status,
        decidedAt: consent.decidedAt,
        version: 1,
        scope: "x11-local",
      };
    }
    config.computer = computer;
  }
  if (value.pendingCredentialMigration !== undefined) {
    if (value.pendingCredentialMigration !== "custom-to-nvidia") {
      throw new ConfigError(`'${path}' has an invalid 'pendingCredentialMigration' value.`);
    }
    config.pendingCredentialMigration = "custom-to-nvidia";
  }
  return config;
}

function validateAuth(value: unknown, path: string): AuthStore {
  if (!isRecord(value)) throw new ConfigError(`'${path}' must contain a JSON object.`);
  const version = value.version ?? 1;
  if (version !== 1) throw new ConfigError(`'${path}' has an unsupported version '${String(version)}'.`);
  if (!isRecord(value.accounts)) throw new ConfigError(`'${path}' has no 'accounts' object.`);

  const accounts: Record<string, StoredAccount> = {};
  for (const [id, entry] of Object.entries(value.accounts)) {
    if (!isRecord(entry)) throw new ConfigError(`'${path}' has an invalid account entry '${id}'.`);
    if (typeof entry.key !== "string" || entry.key.length === 0) {
      throw new ConfigError(`'${path}' account '${id}' has no key.`);
    }
    if (entry.type !== undefined && entry.type !== "api-key") {
      throw new ConfigError(`'${path}' account '${id}' has an unsupported type.`);
    }
    accounts[id] = {
      providerId: typeof entry.providerId === "string" && entry.providerId.length > 0 ? entry.providerId : id,
      label: typeof entry.label === "string" && entry.label.length > 0 ? entry.label : id,
      type: "api-key",
      key: entry.key,
      createdAt: typeof entry.createdAt === "string" ? entry.createdAt : "",
      updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : "",
    };
  }
  return { version: 1, accounts };
}

async function writeJsonFile(path: string, value: unknown, mode: number): Promise<void> {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true, mode: CONFIG_DIR_MODE });
  await chmod(directory, CONFIG_DIR_MODE);

  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode });
  await chmod(temporary, mode);
  await rename(temporary, path);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
