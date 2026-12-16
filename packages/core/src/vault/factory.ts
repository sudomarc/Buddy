import { randomUUID } from "node:crypto";
import type { CredentialVault, VaultOptions, VaultFactory } from "./types.js";
import { createSecretServiceVault } from "./secret-service.js";
import { createWinCredVault } from "./wincred.js";
import { createKeychainVault } from "./keychain.js";
import { FileVault, type FileVaultConfig } from "./file-vault.js";

export type NativeVaultBackend = "secret-service" | "wincred" | "keychain";

/** No supported OS credential backend is available or usable. */
export class SecureVaultUnavailableError extends Error {
  override readonly name = "SecureVaultUnavailableError";
  constructor(message: string) {
    super(message);
  }
}

/** Platform detection result. Plaintext file storage is deliberately excluded. */
export interface PlatformVaultInfo {
  platform: NodeJS.Platform;
  preferredBackend: NativeVaultBackend | "none";
  availableBackends: NativeVaultBackend[];
}

/** Detect an actually usable native vault; never count the plaintext file backend. */
export async function detectPlatformVault(): Promise<PlatformVaultInfo> {
  if (process.platform !== "linux") {
    return { platform: process.platform, preferredBackend: "none", availableBackends: [] };
  }

  const vault = await createSecretServiceVault({ appName: "buddy", serviceName: "buddy-credentials" });
  if (!vault) {
    return { platform: process.platform, preferredBackend: "none", availableBackends: [] };
  }

  try {
    await verifyVault(vault);
    return { platform: process.platform, preferredBackend: "secret-service", availableBackends: ["secret-service"] };
  } catch {
    return { platform: process.platform, preferredBackend: "none", availableBackends: [] };
  } finally {
    await vault.close();
  }
}

/**
 * Create a verified native OS vault.
 *
 * The file vault is intentionally not a production fallback: it stores
 * credentials in plaintext. Unsupported platforms and locked/unavailable
 * keyrings fail closed; callers may instead use provider environment keys.
 */
export async function createBestVault(
  options: VaultOptions,
  _fileConfig?: FileVaultConfig,
): Promise<CredentialVault> {
  const forcedBackend = process.env.BUDDY_VAULT_BACKEND?.trim();
  if (forcedBackend) {
    if (forcedBackend === "file") {
      throw new SecureVaultUnavailableError(
        "The plaintext file vault is disabled for provider credentials. Use the operating-system keyring or an environment variable.",
      );
    }
    if (forcedBackend !== "secret-service") {
      throw new SecureVaultUnavailableError(
        "The requested credential backend is not security-verified for this BUDDY release.",
      );
    }
  }

  if (process.platform !== "linux") {
    throw new SecureVaultUnavailableError(
      "A verified native credential vault is not available for this operating system yet. BUDDY will not store provider keys in plaintext; use provider environment variables instead.",
    );
  }

  const vault = await createSecretServiceVault(options);
  if (!vault) {
    throw new SecureVaultUnavailableError(
      "Linux Secret Service is unavailable. Unlock or install a supported desktop keyring, or provide the provider key through its environment variable. No plaintext fallback was attempted.",
    );
  }

  try {
    await verifyVault(vault);
    return vault;
  } catch {
    await vault.close();
    throw new SecureVaultUnavailableError(
      "Linux Secret Service is present but locked, denied, or not usable. Unlock the OS keyring or use a provider environment variable. No plaintext fallback was attempted.",
    );
  }
}

async function verifyVault(vault: CredentialVault): Promise<void> {
  const id = "__buddy_vault_healthcheck__:" + randomUUID();
  const secret = "buddy-vault-healthcheck-" + randomUUID();
  const now = new Date().toISOString();
  const stored = await vault.set({
    id,
    label: "BUDDY credential vault health check",
    secret,
    metadata: { purpose: "health-check" },
    createdAt: now,
    updatedAt: now,
  });
  if (!stored.ok) throw new Error("Vault write health check failed.");

  let verificationError: Error | undefined;
  try {
    const retrieved = await vault.get(id);
    if (!retrieved.ok || retrieved.value?.secret !== secret) {
      throw new Error("Vault read-back health check failed.");
    }
  } catch {
    verificationError = new Error("Vault read-back health check failed.");
  } finally {
    const deleted = await vault.delete(id);
    if (!deleted.ok || deleted.value !== true) {
      throw new Error("Vault cleanup health check failed.");
    }
  }
  if (verificationError) throw verificationError;

  const afterDelete = await vault.get(id);
  if (!afterDelete.ok || afterDelete.value !== undefined) {
    throw new Error("Vault deletion health check failed.");
  }
}

/** Create a specific backend. FileVault remains available for isolated tests only. */
export async function createVaultByName(
  backend: NativeVaultBackend | "file",
  options: VaultOptions,
  fileConfig: FileVaultConfig,
): Promise<CredentialVault | null> {
  switch (backend) {
    case "secret-service":
      return process.platform === "linux" ? createSecretServiceVault(options) : null;
    case "wincred":
      return process.platform === "win32" ? createWinCredVault(options) : null;
    case "keychain":
      return process.platform === "darwin" ? createKeychainVault(options) : null;
    case "file":
      return new FileVault(options, fileConfig);
  }
}

/** VaultFactory requires explicit file configuration and is intentionally not a default. */
export const vaultFactory: VaultFactory = async () => {
  throw new SecureVaultUnavailableError("Use createBestVault() to create a verified native OS credential vault.");
}
