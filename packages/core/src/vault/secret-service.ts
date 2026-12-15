import { createHash } from "node:crypto";
import type {
  CredentialVault,
  VaultCredential,
  VaultResult,
  VaultError,
  VaultErrorCode,
  VaultOptions,
} from "./types.js";

/** Linux Secret Service implementation using libsecret via `secret-tool` or D-Bus. */
export class SecretServiceVault implements CredentialVault {
  private readonly appName: string;
  private readonly serviceName: string;
  private readonly labelPrefix: string;
  private closed = false;

  constructor(options: VaultOptions) {
    this.appName = options.appName;
    this.serviceName = options.serviceName ?? "buddy-credentials";
    this.labelPrefix = `${this.serviceName}:`;
  }

  /** Check if Secret Service is available by testing `secret-tool` or D-Bus. */
  async isAvailable(): Promise<boolean> {
    if (this.closed) return false;

    // First try secret-tool (common on most Linux distros)
    try {
      const { execFileSync } = await import("node:child_process");
      execFileSync("secret-tool", ["--version"], { stdio: "ignore", timeout: 2000 });
      // Also test that we can actually store a credential
      try {
        const { execFileSync } = await import("node:child_process");
        execFileSync(
          "secret-tool",
          [
            "store",
            "--label",
            "test",
            "application", "test-app",
            "provider", "test-provider",
          ],
          { input: "test", stdio: "ignore", timeout: 5000 },
        );
        // Clean up
        execFileSync(
          "secret-tool",
          ["clear", "application", "test-app", "provider", "test"],
          { stdio: "ignore", timeout: 2000 },
        );
        return true;
      } catch {
        return false;
      }
    } catch {
      // Fallback: try D-Bus directly
    }

    // Check if we can access the Secret Service via D-Bus
    try {
      const { execFileSync } = await import("node:child_process");
      execFileSync("dbus-send", [
        "--session",
        "--dest=org.freedesktop.secrets",
        "--type=method_call",
        "--print-reply",
        "/org/freedesktop/secrets",
        "org.freedesktop.DBus.Introspectable.Introspect",
      ], { stdio: "ignore", timeout: 2000 });
      return true;
    } catch {
      return false;
    }
  }

  /** Store a credential in Secret Service. */
  async set(credential: VaultCredential): Promise<VaultResult<void>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const attributes = this.buildAttributes(credential);
      const secret = credential.secret;

      const { execFileSync } = await import("node:child_process");
      execFileSync(
        "secret-tool",
        [
          "store",
          "--label",
          `${this.labelPrefix}${credential.label}`,
          ...attributes.flatMap(([k, v]) => [k, v]),
        ],
        {
          input: secret,
          stdio: ["pipe", "ignore", "ignore"],
          timeout: 5000,
        },
      );
      return { ok: true };
    } catch (err) {
      return this.handleError(err, "Failed to store credential");
    }
  }

  /** Retrieve a credential from Secret Service. */
  async get(id: string): Promise<VaultResult<VaultCredential | undefined>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const { execFileSync } = await import("node:child_process");
      const output = execFileSync(
        "secret-tool",
        ["lookup", "application", this.appName, "provider", id],
        { stdio: ["ignore", "pipe", "ignore"], timeout: 5000 },
      );

      const secret = output.toString("utf8").trim();
      if (!secret) return { ok: true, value: undefined };

      // Get metadata by searching for the item
      const metadata = await this.getMetadata(id);
      return {
        ok: true,
        value: {
          id,
          label: metadata?.label ?? id,
          secret,
          metadata: metadata?.metadata,
          createdAt: metadata?.createdAt ?? new Date().toISOString(),
          updatedAt: metadata?.updatedAt ?? new Date().toISOString(),
        },
      };
    } catch (err) {
      const error = err as { status?: number; stderr?: Buffer };
      // secret-tool returns non-zero exit code when not found
      if (error.status === 1 || error.status === 2) {
        return { ok: true, value: undefined };
      }
      return this.handleError(err, "Failed to retrieve credential");
    }
  }

  /** Delete a credential from Secret Service. */
  async delete(id: string): Promise<VaultResult<boolean>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const { execFileSync } = await import("node:child_process");
      execFileSync(
        "secret-tool",
        ["clear", "application", this.appName, "provider", id],
        { stdio: "ignore", timeout: 5000 },
      );
      return { ok: true, value: true };
    } catch (err) {
      const error = err as { status?: number };
      if (error.status === 1) return { ok: true, value: false }; // not found
      return this.handleError(err, "Failed to delete credential");
    }
  }

  /** List all credentials for this application. */
  async list(): Promise<VaultResult<Array<{ id: string; label: string }>>> {
    if (this.closed) return this.error("backend_error", "Vault is closed");

    try {
      const { execFileSync } = await import("node:child_process");
      const output = execFileSync(
        "secret-tool",
        ["search", "--all", "application", this.appName],
        { stdio: ["ignore", "pipe", "ignore"], timeout: 5000 },
      );

      const lines = output.toString("utf8").trim().split("\n").filter(Boolean);
      const results: Array<{ id: string; label: string }> = [];

      for (const line of lines) {
        // Format: /org/freedesktop/secrets/collection/... <label> application=<app> provider=<id>
        const providerMatch = line.match(/provider=([^\s]+)/);
        if (providerMatch) {
          const id = providerMatch[1] ?? "";
          let label: string = id;
          const labelMatch = line.match(/^\S+\s+(.+?)\s+application=/);
          if (labelMatch && labelMatch[1] && typeof labelMatch[1] === "string") {
            label = labelMatch[1].replace(this.labelPrefix, "");
          }
          results.push({ id, label });
        }
      }
      return { ok: true, value: results };
    } catch (err) {
      const error = err as { status?: number };
      if (error.status === 1) return { ok: true, value: [] }; // no results
      return this.handleError(err, "Failed to list credentials");
    }
  }

  /** Close the vault. */
  async close(): Promise<void> {
    this.closed = true;
  }

  /** Build attributes for secret-tool. */
  private buildAttributes(credential: VaultCredential): Array<[string, string]> {
    return [
      ["application", this.appName],
      ["provider", credential.id],
      ["label", credential.label],
      ["created", credential.createdAt],
      ["updated", credential.updatedAt],
    ];
  }

  /** Get metadata for a credential by searching. */
  private async getMetadata(id: string): Promise<{
    label: string;
    metadata?: Record<string, string>;
    createdAt: string;
    updatedAt: string;
  } | null> {
    try {
      const { execFileSync } = await import("node:child_process");
      const output = execFileSync(
        "secret-tool",
        ["search", "--all", "application", this.appName, "provider", id],
        { stdio: ["ignore", "pipe", "ignore"], timeout: 5000 },
      );

      const line = output.toString("utf8").trim().split("\n")[0];
      if (!line) return null;

      const labelMatch = line.match(/^\S+\s+(.+?)\s+application=/);
      const label = labelMatch && labelMatch[1] ? labelMatch[1].replace(this.labelPrefix, "") : id;

      return {
        label,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    } catch {
      return null;
    }
  }

  /** Create a standardized vault error. */
  private error(code: VaultErrorCode, message: string, cause?: Error): VaultResult<never> {
    return { ok: false, error: { code, message, cause } };
  }

  /** Handle errors from secret-tool. */
  private handleError(err: unknown, context: string): VaultResult<never> {
    const error = err as Error & { status?: number; stderr?: Buffer };

    if (error.status === 127) {
      return this.error("unavailable", "secret-tool not found", error);
    }
    if (error.status === 126 || error.status === 125) {
      return this.error("io_error", "secret-tool execution failed", error);
    }
    if (error.message?.includes("No such file") || error.message?.includes("ENOENT")) {
      return this.error("unavailable", "Secret Service not available", error);
    }
    if (error.message?.includes("permission") || error.message?.includes("access")) {
      return this.error("access_denied", "Access denied to Secret Service", error);
    }
    // Handle D-Bus connection errors (common in headless environments)
    if (error.message?.includes("D-Bus") || error.message?.includes("dbus") || error.message?.includes("session bus") || error.message?.includes("Could not connect")) {
      return this.error("unavailable", "Secret Service not available (D-Bus connection failed)", error);
    }
    // Handle GNOME Keyring specific errors
    if (error.message?.includes("keyring") || error.message?.includes("Keyring")) {
      return this.error("unavailable", "Secret Service not available (Keyring not available)", error);
    }

    return this.error("backend_error", `${context}: ${error.message ?? String(err)}`, error);
  }
}

/** Create a Secret Service vault if available. */
export async function createSecretServiceVault(
  options: VaultOptions,
): Promise<CredentialVault | null> {
  const vault = new SecretServiceVault(options);
  const available = await vault.isAvailable();
  if (!available) {
    await vault.close();
    return null;
  }
  return vault;
}