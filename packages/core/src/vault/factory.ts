import type { CredentialVault, VaultOptions, VaultFactory } from "./types.js";
import { createSecretServiceVault } from "./secret-service.js";
import { createWinCredVault } from "./wincred.js";
import { createKeychainVault } from "./keychain.js";
import { FileVault, FileVaultConfig } from "./file-vault.js";

/** Platform detection result. */
export interface PlatformVaultInfo {
  platform: NodeJS.Platform;
  preferredBackend: "secret-service" | "wincred" | "keychain" | "file";
  availableBackends: string[];
}

/** Detect the platform and available vault backends. */
export async function detectPlatformVault(): Promise<PlatformVaultInfo> {
  const platform = process.platform;
  const availableBackends: string[] = [];

  // Try each backend in priority order for the platform
  let preferredBackend: PlatformVaultInfo["preferredBackend"] = "file";

  if (platform === "linux") {
    const secretService = await createSecretServiceVault({ appName: "buddy" });
    if (secretService) {
      availableBackends.push("secret-service");
      preferredBackend = "secret-service";
      await secretService.close();
    }
    // File is always available as fallback
    availableBackends.push("file");
  } else if (platform === "win32") {
    const wincred = await createWinCredVault({ appName: "buddy" });
    if (wincred) {
      availableBackends.push("wincred");
      preferredBackend = "wincred";
      await wincred.close();
    }
    availableBackends.push("file");
  } else if (platform === "darwin") {
    const keychain = await createKeychainVault({ appName: "buddy" });
    if (keychain) {
      availableBackends.push("keychain");
      preferredBackend = "keychain";
      await keychain.close();
    }
    availableBackends.push("file");
  } else {
    // Unknown platform, file only
    availableBackends.push("file");
  }

  return { platform, preferredBackend, availableBackends };
}

/** Create the best available vault for the current platform.
 *  Requires a file vault config to be passed for the fallback. */
export async function createBestVault(
  options: VaultOptions,
  fileConfig: FileVaultConfig,
): Promise<CredentialVault> {
  const platform = process.platform;

  // Try platform-specific backends in order of preference
  if (platform === "linux") {
    const vault = await createSecretServiceVault(options);
    if (vault) return vault;
  } else if (platform === "win32") {
    const vault = await createWinCredVault(options);
    if (vault) return vault;
  } else if (platform === "darwin") {
    const vault = await createKeychainVault(options);
    if (vault) return vault;
  }

  // Fallback to file vault (always available)
  return new FileVault(options, fileConfig);
}

/** Create a specific vault by backend name. */
export async function createVaultByName(
  backend: "secret-service" | "wincred" | "keychain" | "file",
  options: VaultOptions,
  fileConfig: FileVaultConfig,
): Promise<CredentialVault | null> {
  switch (backend) {
    case "secret-service":
      return createSecretServiceVault(options);
    case "wincred":
      return createWinCredVault(options);
    case "keychain":
      return createKeychainVault(options);
    case "file":
      return new FileVault(options, fileConfig);
    default:
      return null;
  }
}

/** Vault factory that can be used for dependency injection. */
export const vaultFactory: VaultFactory = async (options) => {
  // This requires fileConfig to be passed; use createBestVault directly instead
  throw new Error("vaultFactory requires fileConfig; use createBestVault instead");
};