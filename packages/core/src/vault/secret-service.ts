import { createHash } from "node:crypto";
import type {
  CredentialVault,
  VaultCredential,
  VaultResult,
  VaultError,
  VaultErrorCode,
  VaultOptions,
} from "./types.js";

type ParsedSecretToolItem = { label: string; attributes: Record<string, string> };

/** Parse libsecret search output; secrets are deliberately ignored. */
function parseSecretToolSearchOutput(output: string): ParsedSecretToolItem[] {
  const items: ParsedSecretToolItem[] = [];
  let current: ParsedSecretToolItem | undefined;
  for (const line of output.split(/\r?\n/)) {
    if (/^\[[^\r\n]*\]$/.test(line.trim())) {
      if (current) items.push(current);
      current = { label: "", attributes: {} };
      continue;
    }
    if (!current) continue;
    const label = line.match(/^label\s*=\s*(.*)$/);
    if (label) { current.label = label[1] ?? ""; continue; }
    const attribute = line.match(/^attribute\.([^=]+?)\s*=\s*(.*)$/);
    if (attribute) current.attributes[(attribute[1] ?? "").trim()] = (attribute[2] ?? "").trim();
    // The "secret = ..." line is intentionally never copied to parsed metadata.
  }
  if (current) items.push(current);
  return items;
}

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
    if (this.closed || process.platform !== "linux") return false;
    try {
      const { execFileSync } = await import("node:child_process");
      execFileSync("secret-tool", ["--version"], { stdio: "ignore", timeout: 2000 });
      return true;
    } catch (error) {
      // Real libsecret `secret-tool` does not support --version; treat its
      // presence (any non-ENOENT failure) as available.
      if (error && (error as { code?: string }).code === "ENOENT") return false;
      return true;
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

      const rawSecret = output.toString("utf8");
      // secret-tool appends one line terminator. Remove only that terminator;
      // String.trim() would silently mutate a credential containing whitespace.
      const secret = rawSecret.replace(/\r?\n$/, "");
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
      let output = "";
      try {
        output = execFileSync(
          "sh",
          ["-c", "secret-tool search --all application \"$1\" 2>&1", "sh", this.appName],
          { encoding: "utf8", timeout: 5000 },
        );
      } catch (error) {
        const err = error as { status?: number; stdout?: string; stderr?: string };
        if (err.status === 1) return { ok: true, value: [] };
        output = (err.stdout ?? "") + "\n" + (err.stderr ?? "");
        if (!output.trim()) throw error;
      }
      const results = parseSecretToolSearchOutput(output)
        .filter((item) => item.attributes.application === this.appName && item.attributes.provider)
        .map((item) => ({
          id: item.attributes.provider!,
          label: item.label.startsWith(this.labelPrefix) ? item.label.slice(this.labelPrefix.length) : item.label,
        }));
      return { ok: true, value: results };
    } catch (err) {
      const error = err as { status?: number };
      if (error.status === 1) return { ok: true, value: [] };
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
      ["metadata", JSON.stringify(credential.metadata ?? {})],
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
      let output = "";
      try {
        output = execFileSync(
          "sh",
          ["-c", "secret-tool search --all application \"$1\" provider \"$2\" 2>&1", "sh", this.appName, id],
          { encoding: "utf8", timeout: 5000 },
        );
      } catch (error) {
        const err = error as { status?: number; stdout?: string; stderr?: string };
        if (err.status === 1) return null;
        output = (err.stdout ?? "") + "\n" + (err.stderr ?? "");
        if (!output.trim()) return null;
      }
      const item = parseSecretToolSearchOutput(output)
        .find((entry) => entry.attributes.application === this.appName && entry.attributes.provider === id);
      if (!item) return null;
      let metadata: Record<string, string> | undefined;
      try {
        const parsed = JSON.parse(item.attributes.metadata ?? "{}") as unknown;
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
          metadata = Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
        }
      } catch { /* Older items may not have metadata. */ }
      return {
        label: item.label.startsWith(this.labelPrefix) ? item.label.slice(this.labelPrefix.length) : item.label,
        ...(metadata ? { metadata } : {}),
        createdAt: item.attributes.created ?? new Date().toISOString(),
        updatedAt: item.attributes.updated ?? new Date().toISOString(),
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
      return this.error("unavailable", "secret-tool not found");
    }
    if (error.status === 126 || error.status === 125) {
      return this.error("io_error", "secret-tool execution failed");
    }
    if (error.message?.includes("No such file") || error.message?.includes("ENOENT")) {
      return this.error("unavailable", "Secret Service not available");
    }
    if (error.message?.includes("permission") || error.message?.includes("access")) {
      return this.error("access_denied", "Access denied to Secret Service");
    }
    // Handle D-Bus connection errors (common in headless environments)
    if (error.message?.includes("D-Bus") || error.message?.includes("dbus") || error.message?.includes("session bus") || error.message?.includes("Could not connect")) {
      return this.error("unavailable", "Secret Service not available (D-Bus connection failed)");
    }
    // Handle GNOME Keyring specific errors
    if (error.message?.includes("keyring") || error.message?.includes("Keyring")) {
      return this.error("unavailable", "Secret Service not available (Keyring not available)");
    }

    // Child-process errors can contain arguments, paths or service output.
    // Never forward raw messages/stderr into user-facing errors or logs.
    return this.error("backend_error", `${context}: native credential service operation failed`);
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