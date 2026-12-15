import { createHash } from "node:crypto";
import type { ProviderDefinition } from "./catalog.js";
import type { AuthStore } from "./store.js";

/** Where the active credential came from. */
export type CredentialSource = "account" | "environment" | "none";

export interface ResolvedCredential {
  source: CredentialSource;
  /** The secret. Never print it. */
  key?: string;
  /** Label of the saved account, when the source is a saved account. */
  label?: string;
  /** Environment variable that supplied the key, when the source is the environment. */
  envName?: string;
  /** Short SHA-256 fingerprint of the key. Safe to display; reveals no secret. */
  fingerprint?: string;
  /** When the saved account was last updated. */
  savedAt?: string;
}

/**
 * Resolves the credential for a provider.
 *
 * Precedence, highest first:
 *  1. an explicitly requested environment variable (for example `--api-key-env`);
 *  2. the credential saved for that provider;
 *  3. the provider's own environment variables, in catalog order;
 *  4. nothing.
 *
 * A saved account wins over an ambient environment variable so that a key the
 * user entered deliberately is not silently replaced by a shell export.
 */
export function resolveCredential(
  provider: ProviderDefinition,
  auth: AuthStore,
  env: NodeJS.ProcessEnv = process.env,
  options: { explicitEnvName?: string } = {},
): ResolvedCredential {
  const explicit = options.explicitEnvName?.trim();
  if (explicit) {
    const value = readEnv(env, explicit);
    if (value !== undefined) {
      return { source: "environment", key: value, envName: explicit, fingerprint: fingerprint(value) };
    }
  }

  const account = auth.accounts[provider.id];
  if (account) {
    return {
      source: "account",
      key: account.key,
      label: account.label,
      fingerprint: fingerprint(account.key),
      ...(account.updatedAt ? { savedAt: account.updatedAt } : {}),
    };
  }

  for (const name of provider.env) {
    const value = readEnv(env, name);
    if (value !== undefined) {
      return { source: "environment", key: value, envName: name, fingerprint: fingerprint(value) };
    }
  }

  return { source: "none" };
}

/** Short, non-reversible identifier of a secret. */
export function fingerprint(key: string): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 12);
}

function readEnv(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[name];
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}
