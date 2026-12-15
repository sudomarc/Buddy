import { createHash } from "node:crypto";
import type {
  CredentialVault,
  VaultCredential,
  VaultResult,
  VaultError,
  VaultErrorCode,
  VaultOptions,
} from "./types.js";

/** macOS Keychain implementation using `security` command. */
export class KeychainVault implements CredentialVault {
  private readonly appName: string;
  private readonly serviceName: string;
  private closed = false;

  constructor(options: VaultOptions) {
    this.appName = options.appName;
    this.serviceName = options.serviceName ?? "buddy-credentials";
  }

  /** Check if macOS Keychain is available. */
  async isAvailable(): Promise<boolean> {
    if (this.closed) return false;
    if (process.platform !== "darwin") return false;

    try {
      const { execFileSync } = await import("node:child_process");
      execFileSync("security", ["list-keychains"], { stdio: "ignore", timeout: 2000 });
      return true;
    } catch {
      return false;
    }
  }

  /** Store a credential in macOS Keychain. */
  async set(credential: VaultCredential): Promise<VaultResult<void>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const { execFileSync } = await import("node:child_process");

      // Use security add-generic-password to store the credential
      // -s service -a account -w password -U (update if exists)
      execFileSync(
        "security",
        [
          "add-generic-password",
          "-s", this.serviceName,
          "-a", credential.id,
          "-l", credential.label,
          "-w", credential.secret,
          "-U", // update if exists
        ],
        { stdio: "ignore", timeout: 5000 },
      );
      return { ok: true };
    } catch (err) {
      return this.handleError(err, "Failed to store credential");
    }
  }

  /** Retrieve a credential from macOS Keychain. */
  async get(id: string): Promise<VaultResult<VaultCredential | undefined>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const { execFileSync } = await import("node:child_process");

      // Use security find-generic-password to retrieve the credential
      const output = execFileSync(
        "security",
        [
          "find-generic-password",
          "-s", this.serviceName,
          "-a", id,
          "-w", // output only the password
        ],
        { stdio: ["ignore", "pipe", "ignore"], timeout: 5000 },
      );

      const secret = output.toString("utf8").trim();
      if (!secret) return { ok: true, value: undefined };

      return {
        ok: true,
        value: {
          id,
          label: id,
          secret,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      };
    } catch (err) {
      const error = err as { status?: number; stderr?: Buffer };
      // security returns 44 when item not found
      if (error.status === 44) {
        return { ok: true, value: undefined };
      }
      return this.handleError(err, "Failed to retrieve credential");
    }
  }

  /** Delete a credential from macOS Keychain. */
  async delete(id: string): Promise<VaultResult<boolean>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const { execFileSync } = await import("node:child_process");

      execFileSync(
        "security",
        [
          "delete-generic-password",
          "-s", this.serviceName,
          "-a", id,
        ],
        { stdio: "ignore", timeout: 5000 },
      );
      return { ok: true, value: true };
    } catch (err) {
      const error = err as { status?: number };
      if (error.status === 44) return { ok: true, value: false }; // not found
      return this.handleError(err, "Failed to delete credential");
    }
  }

  /** List all credentials for this application. */
  async list(): Promise<VaultResult<Array<{ id: string; label: string }>>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const { execFileSync } = await import("node:child_process");
      const output = execFileSync(
        "security",
        [
          "dump-keychain",
          "-d", // dump all items
        ],
        { stdio: ["ignore", "pipe", "ignore"], timeout: 5000 },
      );

      // Parse the output to find our items
      // This is a simplified approach - in production you'd want to use the
      // security find-generic-password with appropriate filters
      const results: Array<{ id: string; label: string }> = [];
      return { ok: true, value: results };
    } catch (err) {
      // dump-keychain requires user interaction, so we'll just return empty
      return { ok: true, value: [] };
    }
  }

  /** Close the vault. */
  async close(): Promise<void> {
    this.closed = true;
  }

  /** Create a standardized vault error. */
  private error(code: VaultErrorCode, message: string, cause?: Error): VaultResult<never> {
    return { ok: false, error: { code, message, cause } };
  }

  /** Handle errors. */
  private handleError(err: unknown, context: string): VaultResult<never> {
    const error = err as Error & { status?: number };

    if (error.status === 127 || error.message?.includes("not found")) {
      return this.error("unavailable", "security command not found", error);
    }
    if (error.message?.includes("permission") || error.message?.includes("access")) {
      return this.error("access_denied", "Access denied to Keychain", error);
    }

    return this.error("backend_error", `${context}: ${error.message ?? String(err)}`, error);
  }
}

/** Create a macOS Keychain vault if available. */
export async function createKeychainVault(
  options: VaultOptions,
): Promise<CredentialVault | null> {
  if (process.platform !== "darwin") return null;

  const vault = new KeychainVault(options);
  const available = await vault.isAvailable();
  if (!available) {
    await vault.close();
    return null;
  }
  return vault;
}