import { readFile, writeFile, mkdir, unlink, stat, rename, open } from "node:fs/promises";
import { dirname } from "node:path";
import { createHash, randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import type { CreateMemoryInput, MemoryRecord, MemoryStore } from "./types.js";
import type { CredentialVault, VaultCredential } from "../vault/types.js";

/** Configuration for the encrypted memory store. */
export interface EncryptedMemoryStoreConfig {
  /** Path to the memory data file. */
  dataPath: string;
  /** Vault for storing/retrieving encryption keys. */
  vault: CredentialVault;
  /** Application name for vault key namespacing. */
  appName: string;
  /** Current time function (for testing). */
  now?: () => Date;
}

/** Internal encrypted record stored on disk. */
interface EncryptedRecord {
  id: string;
  userId: string;
  /** Encrypted content (base64). */
  content: string;
  /** Auth tag for content (base64). */
  contentTag: string;
  /** Encrypted category (base64). */
  category: string;
  /** Auth tag for category (base64). */
  categoryTag: string;
  /** Encrypted source if present (base64). */
  source?: string;
  /** Auth tag for source (base64). */
  sourceTag?: string;
  /** Legacy shared IV used by records written before per-field IVs. */
  iv: string;
  /** Unique AES-GCM nonce for the content field. */
  contentIv?: string;
  /** Unique AES-GCM nonce for the category field. */
  categoryIv?: string;
  /** Unique AES-GCM nonce for the source field. */
  sourceIv?: string;
  createdAt: string;
  updatedAt: string;
}

/** On-disk storage format. */
interface MemoryDataFile {
  version: 1;
  records: Record<string, EncryptedRecord>;
}

/** Durable encrypted memory store implementation.
 *
 * Encryption: AES-256-GCM with per-user keys stored in the vault.
 * Each user gets a unique encryption key derived from a master key
 * stored in the vault, combined with the user ID.
 */
export class EncryptedMemoryStore implements MemoryStore {
  private readonly config: EncryptedMemoryStoreConfig;
  private readonly dataPath: string;
  private readonly vault: CredentialVault;
  private readonly appName: string;
  private readonly now: () => Date;
  private cache: Map<string, MemoryRecord> | null = null;
  private cacheValid = false;

  constructor(config: EncryptedMemoryStoreConfig) {
    this.config = config;
    this.dataPath = config.dataPath;
    this.vault = config.vault;
    this.appName = config.appName;
    this.now = config.now ?? (() => new Date());
  }

  /** Initialize the store (create directory, load data). */
  async initialize(): Promise<void> {
    await mkdir(dirname(this.dataPath), { recursive: true });
    await this.loadCache();
  }

  /** Load and decrypt all records into memory cache. */
  private async loadCache(): Promise<void> {
    this.cache = new Map();

    try {
      const raw = await readFile(this.dataPath, "utf8");
      const data = JSON.parse(raw) as MemoryDataFile;

      if (data.version !== 1) {
        throw new Error(`Unsupported memory data version: ${data.version}`);
      }

      // We don't decrypt all records upfront - decrypt on demand
      // Just build an index of record keys
      for (const [key, record] of Object.entries(data.records)) {
        // Store encrypted record in cache with a marker
        this.cache.set(key, { __encrypted: true, ...record } as any);
      }
    } catch (err) {
      const error = err as NodeJS.ErrnoException;
      if (error.code !== "ENOENT") throw err;
      // File doesn't exist yet - empty store
    }

    this.cacheValid = true;
  }

  /** Get or create the encryption key for a user. */
  private async getUserKey(userId: string): Promise<Uint8Array> {
    const keyId = `memory-key-${this.appName}-${userId}`;

    // Try to get existing key from vault
    const existing = await this.vault.get(keyId);
    if (!existing.ok) {
      const code = existing.error?.code ?? "unknown";
      throw new Error(`Unable to access the existing memory encryption key (${code}); refusing to replace it.`);
    }
    if (existing.value) {
      const secret = existing.value.secret;
      if (typeof secret !== "string") {
        throw new Error("Stored memory encryption key is invalid; refusing to replace it.");
      }
      const keyBytes = Buffer.from(secret, "base64");
      if (keyBytes.length !== 32 || keyBytes.toString("base64") !== secret) {
        throw new Error("Stored memory encryption key is invalid; refusing to replace it.");
      }
      return keyBytes;
    }

    // A new key is created only when the vault positively confirms no key exists.
    const newKey = randomBytes(32);
    const credential: VaultCredential = {
      id: keyId,
      label: `Memory encryption key for user ${userId}`,
      secret: Buffer.from(newKey).toString("base64"),
      metadata: { purpose: "memory-encryption", userId },
      createdAt: this.now().toISOString(),
      updatedAt: this.now().toISOString(),
    };

    const result = await this.vault.set(credential);
    if (!result.ok) {
      throw new Error(`Failed to store memory encryption key: ${result.error?.message}`);
    }

    return newKey;
  }

  /** Derive a record-specific key from the user key. */
  private deriveRecordKey(userKey: Uint8Array, userId: string, recordId: string): Uint8Array {
    const hash = createHash("sha256");
    hash.update(userKey);
    hash.update(userId);
    hash.update(recordId);
    return hash.digest();
  }

  /** Encrypt a string using AES-256-GCM. */
  private encrypt(plaintext: string, key: Uint8Array): { ciphertext: string; iv: string; tag: string } {
    // Each AES-GCM encryption gets a fresh 96-bit nonce; never reuse a nonce
    // with the same record key, even for different fields of one record.
    const encryptionIv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, encryptionIv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      ciphertext: ciphertext.toString("base64"),
      iv: encryptionIv.toString("base64"),
      tag: tag.toString("base64"),
    };
  }

  /** Decrypt a string using AES-256-GCM. */
  private decrypt(ciphertext: string, iv: string, tag: string, key: Uint8Array): string {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(ciphertext, "base64")),
      decipher.final(),
    ]);
    return plaintext.toString("utf8");
  }

  /** Get the cache key for a record. */
  private cacheKey(userId: string, id: string): string {
    return `${userId}\u0000${id}`;
  }

  /** Decrypt a cached encrypted record. */
  private async decryptRecord(userId: string, encrypted: EncryptedRecord): Promise<MemoryRecord> {
    const userKey = await this.getUserKey(userId);
    const recordKey = this.deriveRecordKey(userKey, userId, encrypted.id);

    // Fall back to the legacy shared IV for records written before per-field
    // nonces were introduced. New records always carry independent IVs.
    const content = this.decrypt(encrypted.content, encrypted.contentIv ?? encrypted.iv, encrypted.contentTag, recordKey);
    const category = this.decrypt(encrypted.category, encrypted.categoryIv ?? encrypted.iv, encrypted.categoryTag, recordKey);
    const source = encrypted.source
      ? this.decrypt(encrypted.source, encrypted.sourceIv ?? encrypted.iv, encrypted.sourceTag!, recordKey)
      : undefined;

    const record: MemoryRecord = {
      id: encrypted.id,
      userId: encrypted.userId,
      content,
      category: category as MemoryRecord["category"],
      createdAt: encrypted.createdAt,
      updatedAt: encrypted.updatedAt,
      ...(source ? { source } : {}),
    };

    // Upgrade legacy version-1 records as they are read. This preserves
    // readability while ensuring old shared-nonce ciphertext is not written
    // again after a successful decryption.
    const needsNonceUpgrade = encrypted.contentIv === undefined
      || encrypted.categoryIv === undefined
      || (encrypted.source !== undefined && encrypted.sourceIv === undefined);
    if (needsNonceUpgrade && this.cache) {
      const upgraded = await this.encryptRecord(
        userId,
        encrypted.id,
        content,
        record.category,
        source,
        encrypted.createdAt,
        encrypted.updatedAt,
        userKey,
      );
      this.cache.set(this.cacheKey(userId, encrypted.id), { __encrypted: true, ...upgraded } as any);
      await this.writeCache();
    }

    return record;
  }

  /** Encrypt a record for storage. */
  private async encryptRecord(
    userId: string,
    id: string,
    content: string,
    category: MemoryRecord["category"],
    source: string | undefined,
    createdAt: string,
    updatedAt: string,
    userKey?: Uint8Array,
  ): Promise<EncryptedRecord> {
    const encryptionKey = userKey ?? await this.getUserKey(userId);
    const recordKey = this.deriveRecordKey(encryptionKey, userId, id);

    // Each field is encrypted independently with its own fresh AES-GCM nonce.
    const encryptedContent = this.encrypt(content, recordKey);
    const encryptedCategory = this.encrypt(category, recordKey);
    const encryptedSource = source ? this.encrypt(source, recordKey) : undefined;

    return {
      id,
      userId,
      content: encryptedContent.ciphertext,
      contentTag: encryptedContent.tag,
      category: encryptedCategory.ciphertext,
      categoryTag: encryptedCategory.tag,
      source: encryptedSource?.ciphertext,
      sourceTag: encryptedSource?.tag,
      // Keep `iv` for backwards compatibility with legacy version-1 records.
      iv: encryptedContent.iv,
      contentIv: encryptedContent.iv,
      categoryIv: encryptedCategory.iv,
      ...(encryptedSource === undefined ? {} : { sourceIv: encryptedSource.iv }),
      createdAt,
      updatedAt,
    };
  }

  /** Write the entire cache to disk. */
  private async writeCache(): Promise<void> {
    if (!this.cache) return;

    const data: MemoryDataFile = {
      version: 1,
      records: {},
    };

    for (const [key, record] of this.cache.entries()) {
      // Only store fully encrypted records
      if (record && typeof record === "object" && "__encrypted" in record) {
        const { __encrypted, ...encryptedRecord } = record as any;
        data.records[key] = encryptedRecord;
      }
    }

    const tmpPath = `${this.dataPath}.${process.pid}.tmp`;
    const handle = await open(tmpPath, "w");
    try {
      await handle.writeFile(JSON.stringify(data, null, 2), "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(tmpPath, this.dataPath);
  }

  async create(input: CreateMemoryInput): Promise<MemoryRecord> {
    await this.ensureCacheLoaded();

    const key = this.cacheKey(input.userId, input.id);
    if (this.cache?.has(key)) {
      throw new Error("A memory with this ID already exists for this user.");
    }
    if (!input.content.trim()) throw new TypeError("Memory content cannot be empty.");

    const timestamp = this.now().toISOString();
    const encrypted = await this.encryptRecord(
      input.userId,
      input.id,
      input.content.trim(),
      input.category,
      input.source,
      timestamp,
      timestamp,
    );

    this.cache!.set(key, { __encrypted: true, ...encrypted } as any);
    await this.writeCache();

    return {
      id: input.id,
      userId: input.userId,
      content: input.content.trim(),
      category: input.category,
      createdAt: timestamp,
      updatedAt: timestamp,
      ...(input.source ? { source: input.source } : {}),
    };
  }

  async get(userId: string, id: string): Promise<MemoryRecord | undefined> {
    await this.ensureCacheLoaded();

    const key = this.cacheKey(userId, id);
    const cached = this.cache?.get(key);

    if (!cached) return undefined;
    if (!("__encrypted" in cached)) return cached as MemoryRecord;

    // Decrypt on demand but keep ciphertext in the cache. writeCache() must
    // never omit a record merely because it was read earlier in this process.
    return this.decryptRecord(userId, cached as any);
  }

  async list(userId: string): Promise<MemoryRecord[]> {
    await this.ensureCacheLoaded();

    const results: MemoryRecord[] = [];

    for (const [key, cached] of this.cache!.entries()) {
      if (!key.startsWith(`${userId}\u0000`)) continue;

      if (!("__encrypted" in cached)) {
        results.push(cached as MemoryRecord);
      } else {
        // Keep the encrypted cache entry intact so a later write cannot drop it.
        results.push(await this.decryptRecord(userId, cached as any));
      }
    }

    return results;
  }

  async update(userId: string, id: string, content: string): Promise<MemoryRecord | undefined> {
    await this.ensureCacheLoaded();

    if (!content.trim()) throw new TypeError("Memory content cannot be empty.");

    const key = this.cacheKey(userId, id);
    const cached = this.cache?.get(key);

    if (!cached) return undefined;

    // Get the existing record (decrypt if needed)
    const existing = "__encrypted" in cached
      ? await this.decryptRecord(userId, cached as any)
      : (cached as MemoryRecord);

    const updatedAt = this.now().toISOString();
    const encrypted = await this.encryptRecord(
      userId,
      id,
      content.trim(),
      existing.category,
      existing.source,
      existing.createdAt,
      updatedAt,
    );

    this.cache!.set(key, { __encrypted: true, ...encrypted } as any);
    await this.writeCache();

    return {
      ...existing,
      content: content.trim(),
      updatedAt,
    };
  }

  async delete(userId: string, id: string): Promise<boolean> {
    await this.ensureCacheLoaded();

    const key = this.cacheKey(userId, id);
    const deleted = this.cache?.delete(key);

    if (deleted) {
      await this.writeCache();
    }

    return deleted ?? false;
  }

  async search(userId: string, query: string): Promise<MemoryRecord[]> {
    await this.ensureCacheLoaded();

    const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [];

    const results: MemoryRecord[] = [];

    for (const [key, cached] of this.cache!.entries()) {
      if (!key.startsWith(`${userId}\u0000`)) continue;

      const record = "__encrypted" in cached
        ? await this.decryptRecord(userId, cached as any)
        : (cached as MemoryRecord);

      const text = record.content.toLocaleLowerCase();
      if (terms.every((term) => text.includes(term))) {
        results.push(record);
      }
    }

    return results;
  }

  /** Ensure cache is loaded. */
  private async ensureCacheLoaded(): Promise<void> {
    if (!this.cacheValid) {
      await this.loadCache();
    }
  }

  /** Export all records for a user as plaintext MemoryRecords. */
  async exportRecords(userId: string): Promise<MemoryRecord[]> {
    return this.list(userId);
  }

  /** Import records for a user. Validates userId and stores encrypted. */
  async importRecords(userId: string, records: readonly CreateMemoryInput[]): Promise<MemoryRecord[]> {
    await this.ensureCacheLoaded();
    const imported: MemoryRecord[] = [];
    for (const input of records) {
      if (input.userId !== userId) {
        throw new TypeError("Imported record userId must match the target user.");
      }
      if (!input.content.trim()) throw new TypeError("Memory content cannot be empty.");
      const existing = await this.get(userId, input.id);
      const timestamp = this.now().toISOString();
      const createdAt = existing?.createdAt ?? timestamp;
      const updatedAt = timestamp;
      const encrypted = await this.encryptRecord(
        userId,
        input.id,
        input.content.trim(),
        input.category,
        input.source,
        createdAt,
        updatedAt,
      );
      const key = this.cacheKey(userId, input.id);
      this.cache!.set(key, { __encrypted: true, ...encrypted } as any);
      await this.writeCache();
      imported.push({
        id: input.id,
        userId,
        content: input.content.trim(),
        category: input.category,
        createdAt,
        updatedAt,
        ...(input.source ? { source: input.source } : {}),
      });
    }
    return imported;
  }

  /** Close the store and clear cache. */
  async close(): Promise<void> {
    this.cache = null;
    this.cacheValid = false;
  }
}