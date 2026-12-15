import type { CredentialVault, VaultCredential } from "./types.js";

/** Legacy auth store structure (matches the CLI's AuthStore). */
export interface LegacyAuthStore {
  version: 1;
  accounts: Record<string, {
    providerId: string;
    label: string;
    type: "api-key";
    key: string;
    createdAt: string;
    updatedAt: string;
    metadata?: Record<string, string>;
  }>;
}

/** Provider definition (matches the CLI's ProviderDefinition). */
export interface ProviderDefinition {
  id: string;
  label: string;
  baseUrl: string;
  env: string[];
  requiresKey: boolean;
  local: boolean;
  note: string;
}

/** Result of a migration operation. */
export interface MigrationResult {
  success: boolean;
  migrated: string[];
  failed: Array<{ id: string; error: string }>;
  skipped: string[];
}

/** Read the legacy auth store. This function should be provided by the consumer
 *  to avoid circular dependencies between core and cli packages. */
export type ReadLegacyAuthFn = (env: NodeJS.ProcessEnv) => Promise<LegacyAuthStore>;

/** Get the list of providers. This function should be provided by the consumer. */
export type GetProvidersFn = (config: { providers?: Record<string, any>; provider?: string }) => Promise<ProviderDefinition[]>;

/** Write the legacy auth store. This function should be provided by the consumer. */
export type WriteLegacyAuthFn = (auth: LegacyAuthStore, env: NodeJS.ProcessEnv) => Promise<void>;

/** Migrate credentials from the legacy auth.json to the vault. */
export async function migrateFromLegacyStore(
  vault: CredentialVault,
  config: { providers?: Record<string, any>; provider?: string },
  env: NodeJS.ProcessEnv,
  readLegacyAuth: ReadLegacyAuthFn,
  getProviders: GetProvidersFn,
): Promise<MigrationResult> {
  const auth = await readLegacyAuth(env);
  const providers = await getProviders(config);

  const migrated: string[] = [];
  const failed: Array<{ id: string; error: string }> = [];
  const skipped: string[] = [];

  for (const [providerId, account] of Object.entries(auth.accounts)) {
    try {
      // Find the provider definition to get the label
      const provider = providers.find((p: ProviderDefinition) => p.id === providerId);
      const label = provider?.label ?? account.label ?? providerId;

      const credential: VaultCredential = {
        id: account.providerId,
        label,
        secret: account.key,
        metadata: {
          migratedFrom: "auth.json",
          originalCreatedAt: account.createdAt,
        },
        createdAt: account.createdAt || new Date().toISOString(),
        updatedAt: account.updatedAt || new Date().toISOString(),
      };

      const result = await vault.set(credential);
      if (result.ok) {
        migrated.push(providerId);
      } else {
        failed.push({ id: providerId, error: result.error?.message ?? "Unknown error" });
      }
    } catch (err) {
      failed.push({ id: providerId, error: String(err) });
    }
  }

  return {
    success: failed.length === 0,
    migrated,
    failed,
    skipped,
  };
}

/** Verify that all credentials in the legacy store exist in the vault. */
export async function verifyMigration(
  vault: CredentialVault,
  config: { providers?: Record<string, any>; provider?: string },
  env: NodeJS.ProcessEnv,
  readLegacyAuth: ReadLegacyAuthFn,
): Promise<{ verified: string[]; missing: string[] }> {
  const auth = await readLegacyAuth(env);
  const verified: string[] = [];
  const missing: string[] = [];

  for (const providerId of Object.keys(auth.accounts)) {
    const result = await vault.get(providerId);
    if (result.ok && result.value) {
      verified.push(providerId);
    } else {
      missing.push(providerId);
    }
  }

  return { verified, missing };
}

/** Remove migrated credentials from the legacy store after successful verification. */
export async function cleanupLegacyStore(
  config: { providers?: Record<string, any>; provider?: string },
  env: NodeJS.ProcessEnv,
  providerIds: string[],
  readLegacyAuth: ReadLegacyAuthFn,
  writeLegacyAuth: WriteLegacyAuthFn,
): Promise<void> {
  const auth = await readLegacyAuth(env);

  for (const providerId of providerIds) {
    delete auth.accounts[providerId];
  }

  await writeLegacyAuth(auth, env);
}