/** Credential entry stored in the vault. */
export interface VaultCredential {
  /** Unique identifier for the credential (provider id). */
  id: string;
  /** Human-readable label for the credential. */
  label: string;
  /** The secret value (API key, token, etc.). Never logged. */
  secret: string;
  /** Optional metadata. */
  metadata?: Record<string, string>;
  /** ISO timestamp when the credential was created. */
  createdAt: string;
  /** ISO timestamp when the credential was last updated. */
  updatedAt: string;
}

/** Result of a vault operation. */
export interface VaultResult<T> {
  ok: boolean;
  value?: T;
  error?: VaultError;
}

/** Vault error codes. */
export type VaultErrorCode =
  | "unavailable"
  | "locked"
  | "not_found"
  | "access_denied"
  | "io_error"
  | "invalid_input"
  | "backend_error";

/** Vault error with code and message. */
export interface VaultError {
  code: VaultErrorCode;
  message: string;
  /** Original error, if any. Never serialized. */
  cause?: Error;
}

/** Platform-neutral credential vault contract. */
export interface CredentialVault {
  /** Check if the vault backend is available on this system. */
  isAvailable(): Promise<boolean>;

  /** Store a credential. Overwrites if id exists. */
  set(credential: VaultCredential): Promise<VaultResult<void>>;

  /** Retrieve a credential by id. */
  get(id: string): Promise<VaultResult<VaultCredential | undefined>>;

  /** Delete a credential by id. */
  delete(id: string): Promise<VaultResult<boolean>>;

  /** List all stored credential ids and labels (no secrets). */
  list(): Promise<VaultResult<Array<{ id: string; label: string }>>>;

  /** Close the vault and release any resources. */
  close(): Promise<void>;
}

/** Options for creating a vault. */
export interface VaultOptions {
  /** Application name for namespacing. */
  appName: string;
  /** Optional service name for Linux Secret Service. */
  serviceName?: string;
}

/** Factory function type for creating vault instances. */
export type VaultFactory = (options: VaultOptions) => Promise<CredentialVault>;