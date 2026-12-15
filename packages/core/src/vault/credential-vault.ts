import { createBestVault, createVaultByName, detectPlatformVault, FileVaultConfig, VaultCredential, CredentialVault, ProviderDefinition } from "./index.js";

export interface CredentialVaultServiceOptions {
  appName: string;
  fileVaultConfig: FileVaultConfig;
}

export class CredentialVaultService {
  private vault: CredentialVault | null = null;
  private initialized = false;
  private readonly options: CredentialVaultServiceOptions;

  constructor(options: CredentialVaultServiceOptions) {
    this.options = options;
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;

    const vault = await createBestVault(
      { appName: this.options.appName, serviceName: "buddy-credentials" },
      this.options.fileVaultConfig
    );
    this.vault = vault;
    this.initialized = true;
  }

  async getVaultInfo(): Promise<{ backend: string; available: boolean }> {
    if (!this.vault) {
      const info = await detectPlatformVault();
      return { backend: info.preferredBackend, available: info.availableBackends.length > 0 };
    }
    const available = await this.vault.isAvailable();
    return { backend: this.vault.constructor.name, available };
  }

  async storeCredential(credential: VaultCredential): Promise<void> {
    this.ensureInitialized();
    const result = await this.vault!.set(credential);
    if (!result.ok) {
      throw new Error(`Failed to store credential: ${result.error?.message}`);
    }
  }

  async getCredential(id: string): Promise<VaultCredential | undefined> {
    this.ensureInitialized();
    const result = await this.vault!.get(id);
    if (!result.ok) {
      throw new Error(`Failed to get credential: ${result.error?.message}`);
    }
    return result.value;
  }

  async deleteCredential(id: string): Promise<boolean> {
    this.ensureInitialized();
    const result = await this.vault!.delete(id);
    if (!result.ok) {
      throw new Error(`Failed to delete credential: ${result.error?.message}`);
    }
    return result.value ?? false;
  }

  async listCredentials(): Promise<Array<{ id: string; label: string }>> {
    this.ensureInitialized();
    const result = await this.vault!.list();
    if (!result.ok) {
      throw new Error(`Failed to list credentials: ${result.error?.message}`);
    }
    return result.value ?? [];
  }

  async migrateFromLegacyStore(
    config: { providers?: Record<string, any>; provider?: string },
    readLegacyAuth: (env: NodeJS.ProcessEnv) => Promise<{ version: 1; accounts: Record<string, { providerId: string; label: string; type: string; key: string; createdAt: string; updatedAt: string }> }>,
    getProviders: (config: any) => Promise<ProviderDefinition[]>,
    env: NodeJS.ProcessEnv = process.env
  ): Promise<{ migrated: string[]; failed: Array<{ id: string; error: string }> }> {
    this.ensureInitialized();

    const { migrateFromLegacyStore } = await import("./migration.js");
    const result = await migrateFromLegacyStore(this.vault!, config, env, readLegacyAuth, getProviders);
    return { migrated: result.migrated, failed: result.failed };
  }

  async close(): Promise<void> {
    if (this.vault) {
      await this.vault.close();
      this.vault = null;
      this.initialized = false;
    }
  }

  private ensureInitialized(): void {
    if (!this.initialized || !this.vault) {
      throw new Error("CredentialVaultService not initialized. Call initialize() first.");
    }
  }
}

export async function createCredentialVaultService(options: CredentialVaultServiceOptions): Promise<CredentialVaultService> {
  const service = new CredentialVaultService(options);
  await service.initialize();
  return service;
}