import { chmod, mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type {
  CredentialVault,
  VaultCredential,
  VaultResult,
  VaultError,
  VaultErrorCode,
  VaultOptions,
} from "./types.js";

/** Configuration for the file vault. */
export interface FileVaultConfig {
  /** Path to the credential file. */
  authPath: string;
  /** Directory mode (default 0o700). */
  dirMode: number;
  /** File mode (default 0o600). */
  fileMode: number;
}

/** File-based vault using a JSON file with owner-only permissions.
 *  This is the fallback for systems without OS keychain support.
 *  WARNING: Stores secrets in plaintext (owner-only permissions). */
export class FileVault implements CredentialVault {
  private readonly config: FileVaultConfig;
  private closed = false;

  constructor(options: VaultOptions, config: FileVaultConfig) {
    this.config = config;
  }

  /** File vault is always available (uses local filesystem). */
  async isAvailable(): Promise<boolean> {
    return !this.closed;
  }

  /** Store a credential in the auth.json file. */
  async set(credential: VaultCredential): Promise<VaultResult<void>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const path = this.config.authPath;
      const auth = await this.readAuth(path);

      const now = new Date().toISOString();
      const previous = auth.accounts[credential.id];

      auth.accounts[credential.id] = {
        providerId: credential.id,
        label: credential.label,
        type: "api-key",
        key: credential.secret,
        createdAt: previous?.createdAt ?? credential.createdAt,
        updatedAt: credential.updatedAt ?? now,
      };

      await this.writeAuth(path, auth);
      return { ok: true };
    } catch (err) {
      return this.handleError(err, "Failed to store credential");
    }
  }

  /** Retrieve a credential from the auth.json file. */
  async get(id: string): Promise<VaultResult<VaultCredential | undefined>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const path = this.config.authPath;
      const auth = await this.readAuth(path);

      const account = auth.accounts[id];
      if (!account) return { ok: true, value: undefined };

      return {
        ok: true,
        value: {
          id: account.providerId,
          label: account.label,
          secret: account.key,
          metadata: account.metadata,
          createdAt: account.createdAt,
          updatedAt: account.updatedAt,
        },
      };
    } catch (err) {
      return this.handleError(err, "Failed to retrieve credential");
    }
  }

  /** Delete a credential from the auth.json file. */
  async delete(id: string): Promise<VaultResult<boolean>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const path = this.config.authPath;
      const auth = await this.readAuth(path);

      if (!(id in auth.accounts)) return { ok: true, value: false };

      delete auth.accounts[id];
      await this.writeAuth(path, auth);

      // If no more accounts, remove the file
      if (Object.keys(auth.accounts).length === 0) {
        try {
          await unlink(path);
        } catch {
          // Ignore errors removing empty file
        }
      }

      return { ok: true, value: true };
    } catch (err) {
      return this.handleError(err, "Failed to delete credential");
    }
  }

  /** List all credentials (without secrets). */
  async list(): Promise<VaultResult<Array<{ id: string; label: string }>>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const path = this.config.authPath;
      const auth = await this.readAuth(path);

      const results = Object.values(auth.accounts).map((account) => ({
        id: account.providerId,
        label: account.label,
      }));

      return { ok: true, value: results };
    } catch (err) {
      return this.handleError(err, "Failed to list credentials");
    }
  }

  /** Close the vault. */
  async close(): Promise<void> {
    this.closed = true;
  }

  /** Read the auth file. */
  private async readAuth(path: string): Promise<{ version: 1; accounts: Record<string, any> }> {
    try {
      const raw = await readFile(path, "utf8");
      return JSON.parse(raw);
    } catch (err) {
      const error = err as NodeJS.ErrnoException;
      if (error.code === "ENOENT") {
        return { version: 1, accounts: {} };
      }
      throw err;
    }
  }

  /** Write the auth file atomically with owner-only permissions. */
  private async writeAuth(path: string, auth: { version: 1; accounts: Record<string, any> }): Promise<void> {
    const directory = dirname(path);
    await mkdir(directory, { recursive: true, mode: this.config.dirMode });
    await chmod(directory, this.config.dirMode);

    const temporary = `${path}.${process.pid}.tmp`;
    await writeFile(temporary, `${JSON.stringify(auth, null, 2)}\n`, { mode: this.config.fileMode });
    await chmod(temporary, this.config.fileMode);
    await rename(temporary, path);
  }

  /** Create a standardized vault error. */
  private error(code: VaultErrorCode, message: string, cause?: Error): VaultResult<never> {
    return { ok: false, error: { code, message, cause } };
  }

  /** Handle errors. */
  private handleError(err: unknown, context: string): VaultResult<never> {
    const error = err as Error & { code?: string };

    if (error.code === "EACCES" || error.code === "EPERM") {
      return this.error("access_denied", "Permission denied accessing credential file", error);
    }
    if (error.code === "ENOENT") {
      return this.error("not_found", "Credential file not found", error);
    }

    return this.error("backend_error", `${context}: ${error.message ?? String(err)}`, error);
  }
}

/** Create a file-based vault (always available as fallback). */
export async function createFileVault(
  options: VaultOptions,
  config: FileVaultConfig,
): Promise<CredentialVault> {
  return new FileVault(options, config);
}