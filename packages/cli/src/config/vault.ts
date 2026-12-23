import { createCredentialVaultService, type CredentialVaultService, type FileVaultConfig } from "@buddy/core";
import { authPath } from "./paths.js";
import { clearAuth, readAuth, readConfig, writeConfig, type AuthStore } from "./store.js";

export function credentialVaultConfig(env: NodeJS.ProcessEnv = process.env): FileVaultConfig {
  return { authPath: authPath(env), dirMode: 0o700, fileMode: 0o600 };
}

export async function openCredentialVault(env: NodeJS.ProcessEnv = process.env): Promise<CredentialVaultService> {
  return createCredentialVaultService({ appName: "buddy", fileVaultConfig: credentialVaultConfig(env) });
}

export function emptyAuthStore(): AuthStore {
  return { version: 1, accounts: {} };
}

/** Load credentials from the native vault, migrating legacy auth.json only after read-back verification. */
export async function loadVaultAuth(
  vault: CredentialVaultService,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ auth: AuthStore; warning?: string; migrated: string[] }> {
  const migrated: string[] = [];
  let warning: string | undefined;

  try {
    const legacy = await readAuth(env);
    const legacyEntries = Object.values(legacy.accounts);
    for (const account of legacyEntries) {
      const existing = await vault.getCredential(account.providerId);
      if (existing && existing.secret !== account.key) {
        throw new Error("A different credential already exists in the OS keyring.");
      }
      if (!existing) {
        await vault.storeCredential({
          id: account.providerId,
          label: account.label,
          secret: account.key,
          metadata: { migratedFrom: "auth.json" },
          createdAt: account.createdAt || new Date().toISOString(),
          updatedAt: account.updatedAt || new Date().toISOString(),
        });
      }
      const verified = await vault.getCredential(account.providerId);
      if (!verified || verified.secret !== account.key) {
        throw new Error("Credential read-back verification failed.");
      }
      migrated.push(account.providerId);
    }

    if (legacyEntries.length > 0) {
      // Delete the plaintext source only after every credential was read back unchanged.
      await clearAuth(env);
    }
  } catch {
    warning = "Some legacy credentials could not be migrated. The old auth.json file was preserved; review the OS keyring before removing it."; 
  }

  const auth = emptyAuthStore();
  try {
    const entries = await vault.listCredentials();
    for (const entry of entries) {
      const credential = await vault.getCredential(entry.id);
      if (!credential) continue;
      auth.accounts[entry.id] = {
        providerId: credential.id,
        label: credential.label,
        type: "api-key",
        key: credential.secret,
        createdAt: credential.createdAt,
        updatedAt: credential.updatedAt,
      };
    }
  } catch {
    warning = warning ?? "The OS keyring could not be read. Saved credentials are unavailable for this session."; 
  }

  // Legacy `custom` provider retirement: move its credential to the official
  // NVIDIA provider when the config migration flagged it, or signal that the
  // credential is kept intact when `custom` pointed somewhere else. A key is
  // never silently dropped or overwritten.
  try {
    const config = await readConfig(env);
    if (config.pendingCredentialMigration === "custom-to-nvidia") {
      const legacyAccount = auth.accounts.custom;
      if (!legacyAccount) {
        // No custom credential in the vault. Only clear the flag when no
        // legacy auth.json entry is still waiting for a usable vault.
        const legacyFile = await readAuth(env).catch(() => undefined);
        if (!legacyFile?.accounts.custom) {
          const { pendingCredentialMigration: _done, ...rest } = config;
          await writeConfig(rest, env).catch(() => undefined);
        }
      } else if (!auth.accounts.nvidia) {
        await vault.storeCredential({
          id: "nvidia",
          label: "NVIDIA",
          secret: legacyAccount.key,
          metadata: { provider: "nvidia", migratedFrom: "custom" },
          createdAt: legacyAccount.createdAt || new Date().toISOString(),
          updatedAt: legacyAccount.updatedAt || new Date().toISOString(),
        });
        const verified = await vault.getCredential("nvidia");
        if (!verified || verified.secret !== legacyAccount.key) {
          throw new Error("Credential read-back verification failed.");
        }
        await vault.deleteCredential("custom");
        auth.accounts.nvidia = { ...legacyAccount, providerId: "nvidia", label: "NVIDIA" };
        delete auth.accounts.custom;
        migrated.push("custom->nvidia");
        const { pendingCredentialMigration: _done, ...rest } = config;
        await writeConfig(rest, env).catch(() => undefined);
      } else {
        warning = warning
          ?? "Un credential « custom » et un credential NVIDIA existent tous les deux : les deux sont conservés. "
          + "Supprime celui en trop avec 'buddy auth logout custom'.";
      }
    } else if (config.providers?.custom && auth.accounts.custom) {
      warning = warning
        ?? "Le credential de l'ancien provider « custom » est conservé intact dans le coffre "
        + "(visible dans 'buddy auth list', supprimable avec 'buddy auth logout custom').";
    }
  } catch {
    warning = warning
      ?? "La migration du credential « custom » vers NVIDIA n'a pas pu se faire ; la clé est conservée intacte.";
  }

  return { auth, ...(warning ? { warning } : {}), migrated };
}
