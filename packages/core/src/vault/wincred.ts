import { createHash } from "node:crypto";
import type {
  CredentialVault,
  VaultCredential,
  VaultResult,
  VaultError,
  VaultErrorCode,
  VaultOptions,
} from "./types.js";

/** Windows Credential Manager implementation using `cmdkey` or PowerShell. */
export class WinCredVault implements CredentialVault {
  private readonly appName: string;
  private readonly targetPrefix: string;
  private closed = false;

  constructor(options: VaultOptions) {
    this.appName = options.appName;
    this.targetPrefix = `${options.appName}:`;
  }

  /** Check if Windows Credential Manager is available. */
  async isAvailable(): Promise<boolean> {
    if (this.closed) return false;
    if (process.platform !== "win32") return false;

    try {
      const { execFileSync } = await import("node:child_process");
      execFileSync("cmdkey", ["/list"], { stdio: "ignore", timeout: 2000 });
      return true;
    } catch {
      return false;
    }
  }

  /** Store a credential in Windows Credential Manager. */
  async set(credential: VaultCredential): Promise<VaultResult<void>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const target = `${this.targetPrefix}${credential.id}`;
      const { execFileSync } = await import("node:child_process");

      // Use cmdkey to add/update the credential
      // cmdkey /add:target /user:label /pass:secret
      execFileSync(
        "cmdkey",
        ["/add:" + target, "/user:" + credential.label, "/pass:" + credential.secret],
        { stdio: "ignore", timeout: 5000 },
      );
      return { ok: true };
    } catch (err) {
      return this.handleError(err, "Failed to store credential");
    }
  }

  /** Retrieve a credential from Windows Credential Manager. */
  async get(id: string): Promise<VaultResult<VaultCredential | undefined>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const target = `${this.targetPrefix}${id}`;
      const { execFileSync } = await import("node:child_process");

      // Use PowerShell to retrieve the credential
      const output = execFileSync(
        "powershell",
        [
          "-NoProfile",
          "-Command",
          `
            $cred = Get-StoredCredential -Target "${target}" -ErrorAction SilentlyContinue
            if ($cred) { Write-Output $cred.Password }
          `,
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
      return this.handleError(err, "Failed to retrieve credential");
    }
  }

  /** Delete a credential from Windows Credential Manager. */
  async delete(id: string): Promise<VaultResult<boolean>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const target = `${this.targetPrefix}${id}`;
      const { execFileSync } = await import("node:child_process");

      execFileSync("cmdkey", ["/delete:" + target], { stdio: "ignore", timeout: 5000 });
      return { ok: true, value: true };
    } catch (err) {
      const error = err as { status?: number };
      if (error.status === 1) return { ok: true, value: false };
      return this.handleError(err, "Failed to delete credential");
    }
  }

  /** List all credentials for this application. */
  async list(): Promise<VaultResult<Array<{ id: string; label: string }>>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const { execFileSync } = await import("node:child_process");
      const output = execFileSync("cmdkey", ["/list"], { stdio: ["ignore", "pipe", "ignore"], timeout: 5000 });

      const lines = output.toString("utf8").split("\n");
      const results: Array<{ id: string; label: string }> = [];

      for (const line of lines) {
        // Format: Target: <target>  User: <user>
        const targetMatch = line.match(/Target:\s+(\S+)/);
        const userMatch = line.match(/User:\s+(\S+)/);
        if (targetMatch && targetMatch[1] && typeof targetMatch[1] === "string") {
          if (targetMatch[1].startsWith(this.targetPrefix)) {
            const id = targetMatch[1].replace(this.targetPrefix, "");
            let label = id;
            if (userMatch && userMatch[1] && typeof userMatch[1] === "string") {
              label = userMatch[1];
            }
            results.push({ id, label });
          }
        }
      }
      return { ok: true, value: results };
    } catch (err) {
      return this.handleError(err, "Failed to list credentials");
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
      return this.error("unavailable", "cmdkey not found", error);
    }
    if (error.message?.includes("permission") || error.message?.includes("access")) {
      return this.error("access_denied", "Access denied to Credential Manager", error);
    }

    return this.error("backend_error", `${context}: ${error.message ?? String(err)}`, error);
  }
}

/** Create a Windows Credential Manager vault if available. */
export async function createWinCredVault(
  options: VaultOptions,
): Promise<CredentialVault | null> {
  if (process.platform !== "win32") return null;

  const vault = new WinCredVault(options);
  const available = await vault.isAvailable();
  if (!available) {
    await vault.close();
    return null;
  }
  return vault;
}