export {
  CredentialVault,
  VaultCredential,
  VaultResult,
  VaultError,
  VaultErrorCode,
  VaultOptions,
  VaultFactory,
} from "./types.js";

export {
  SecretServiceVault,
  createSecretServiceVault,
} from "./secret-service.js";

export {
  WinCredVault,
  createWinCredVault,
} from "./wincred.js";

export {
  KeychainVault,
  createKeychainVault,
} from "./keychain.js";

export {
  FileVault,
  createFileVault,
  FileVaultConfig,
} from "./file-vault.js";

export {
  SecureVaultUnavailableError,
  detectPlatformVault,
  createBestVault,
  createVaultByName,
  vaultFactory,
  PlatformVaultInfo,
} from "./factory.js";

export {
  migrateFromLegacyStore,
  verifyMigration,
  cleanupLegacyStore,
  MigrationResult,
  ProviderDefinition,
} from "./migration.js";

export {
  CredentialVaultService,
  CredentialVaultServiceOptions,
  createCredentialVaultService,
} from "./credential-vault.js";