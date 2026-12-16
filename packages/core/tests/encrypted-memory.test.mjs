import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { createHash, createCipheriv, randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EncryptedMemoryStore } from "../dist/index.js";
import { FileVault } from "../dist/index.js";

async function createTestSetup() {
  const tempDir = await mkdtemp(join(tmpdir(), "buddy-memory-test-"));
  const dataPath = join(tempDir, "memory.json");
  const vaultDir = join(tempDir, "vault");
  const vaultConfig = {
    authPath: join(vaultDir, "auth.json"),
    dirMode: 0o700,
    fileMode: 0o600,
  };

  const vault = new FileVault({ appName: "buddy-test" }, vaultConfig);
  const store = new EncryptedMemoryStore({
    dataPath,
    vault,
    appName: "buddy-test",
  });

  await store.initialize();

  return { store, vault, tempDir, cleanup: async () => { await store.close(); await rm(tempDir, { recursive: true, force: true }); } };
}

test("encrypted memory store creates, reads, updates, and deletes records", async () => {
  const { store, cleanup } = await createTestSetup();

  try {
    // Create
    const created = await store.create({
      id: "mem-1",
      userId: "user-1",
      content: "User prefers concise answers",
      category: "preference",
      source: "conversation",
    });
    assert.equal(created.content, "User prefers concise answers");
    assert.equal(created.category, "preference");
    assert.equal(created.source, "conversation");

    // Get
    const retrieved = await store.get("user-1", "mem-1");
    assert.ok(retrieved);
    assert.equal(retrieved.content, "User prefers concise answers");
    assert.equal(retrieved.category, "preference");
    assert.equal(retrieved.source, "conversation");

    // Update
    const updated = await store.update("user-1", "mem-1", "User prefers detailed technical answers");
    assert.ok(updated);
    assert.equal(updated.content, "User prefers detailed technical answers");
    assert.ok(updated.updatedAt > created.updatedAt);

    // List
    const listed = await store.list("user-1");
    assert.equal(listed.length, 1);
    assert.equal(listed[0].content, "User prefers detailed technical answers");

    // Search
    const searched = await store.search("user-1", "technical");
    assert.equal(searched.length, 1);
    assert.equal(searched[0].id, "mem-1");

    // Delete
    const deleted = await store.delete("user-1", "mem-1");
    assert.equal(deleted, true);

    const afterDelete = await store.get("user-1", "mem-1");
    assert.equal(afterDelete, undefined);
  } finally {
    await cleanup();
  }
});

test("encrypted memory store isolates data by user", async () => {
  const { store, cleanup } = await createTestSetup();

  try {
    await store.create({ id: "mem-1", userId: "user-1", content: "Alice's secret", category: "fact" });
    await store.create({ id: "mem-1", userId: "user-2", content: "Bob's secret", category: "fact" });

    const alice = await store.list("user-1");
    const bob = await store.list("user-2");

    assert.equal(alice.length, 1);
    assert.equal(alice[0].content, "Alice's secret");

    assert.equal(bob.length, 1);
    assert.equal(bob[0].content, "Bob's secret");

    // Search should be isolated
    const aliceSearch = await store.search("user-1", "secret");
    const bobSearch = await store.search("user-2", "secret");
    assert.equal(aliceSearch[0].content, "Alice's secret");
    assert.equal(bobSearch[0].content, "Bob's secret");
  } finally {
    await cleanup();
  }
});

test("encrypted memory store persists across reinitialization", async () => {
  const { tempDir, cleanup } = await createTestSetup();
  const dataPath = join(tempDir, "memory.json");
  const vaultDir = join(tempDir, "vault");
  const vaultConfig = {
    authPath: join(vaultDir, "auth.json"),
    dirMode: 0o700,
    fileMode: 0o600,
  };

  try {
    // First session
    const { FileVault, EncryptedMemoryStore } = await import("../dist/index.js");
    const vault1 = new FileVault({ appName: "buddy-test" }, vaultConfig);
    const store1 = new EncryptedMemoryStore({ dataPath, vault: vault1, appName: "buddy-test" });
    await store1.initialize();

    await store1.create({ id: "mem-1", userId: "user-1", content: "Persistent memory", category: "fact" });
    await store1.close();

    // Second session (new instance)
    const vault2 = new FileVault({ appName: "buddy-test" }, vaultConfig);
    const store2 = new EncryptedMemoryStore({ dataPath, vault: vault2, appName: "buddy-test" });
    await store2.initialize();

    const retrieved = await store2.get("user-1", "mem-1");
    assert.ok(retrieved);
    assert.equal(retrieved.content, "Persistent memory");

    await store2.close();
  } finally {
    await cleanup();
  }
});

test("encrypted memory store rejects empty content", async () => {
  const { store, cleanup } = await createTestSetup();

  try {
    await assert.rejects(
      store.create({ id: "mem-1", userId: "user-1", content: "   ", category: "fact" }),
      /cannot be empty/,
    );
    await assert.rejects(
      store.update("user-1", "mem-1", "   "),
      /cannot be empty/,
    );
  } finally {
    await cleanup();
  }
});

test("encrypted memory store rejects duplicate IDs", async () => {
  const { store, cleanup } = await createTestSetup();

  try {
    await store.create({ id: "mem-1", userId: "user-1", content: "First", category: "fact" });
    await assert.rejects(
      store.create({ id: "mem-1", userId: "user-1", content: "Second", category: "fact" }),
      /already exists/,
    );
  } finally {
    await cleanup();
  }
});

test("encrypted memory store handles missing records gracefully", async () => {
  const { store, cleanup } = await createTestSetup();

  try {
    const missing = await store.get("user-1", "nonexistent");
    assert.equal(missing, undefined);

    const updated = await store.update("user-1", "nonexistent", "content");
    assert.equal(updated, undefined);

    const deleted = await store.delete("user-1", "nonexistent");
    assert.equal(deleted, false);
  } finally {
    await cleanup();
  }
});

test("encrypted memory store search returns empty for no matches", async () => {
  const { store, cleanup } = await createTestSetup();

  try {
    await store.create({ id: "mem-1", userId: "user-1", content: "Apple banana", category: "fact" });
    await store.create({ id: "mem-2", userId: "user-1", content: "Cherry date", category: "fact" });

    const results = await store.search("user-1", "nonexistent");
    assert.equal(results.length, 0);

    const emptyQuery = await store.search("user-1", "");
    assert.equal(emptyQuery.length, 0);

    const whitespaceQuery = await store.search("user-1", "   ");
    assert.equal(whitespaceQuery.length, 0);
  } finally {
    await cleanup();
  }
});

test("encrypted memory store uses different keys per user", async () => {
  const { store, cleanup } = await createTestSetup();

  try {
    await store.create({ id: "mem-1", userId: "user-1", content: "Same content", category: "fact" });
    await store.create({ id: "mem-1", userId: "user-2", content: "Same content", category: "fact" });

    // Both should be stored and retrievable independently
    const r1 = await store.get("user-1", "mem-1");
    const r2 = await store.get("user-2", "mem-1");

    assert.ok(r1);
    assert.ok(r2);
    assert.equal(r1.content, "Same content");
    assert.equal(r2.content, "Same content");
  } finally {
    await cleanup();
  }
});
test("encrypted fields use distinct AES-GCM nonces", async () => {
  const { store, tempDir, cleanup } = await createTestSetup();
  try {
    await store.create({
      id: "nonce-check",
      userId: "user-1",
      content: "Private content",
      category: "fact",
      source: "conversation",
    });
    const persisted = JSON.parse(await readFile(join(tempDir, "memory.json"), "utf8"));
    const record = Object.values(persisted.records)[0];
    const ivs = [record.contentIv, record.categoryIv, record.sourceIv];
    assert.ok(ivs.every((iv) => typeof iv === "string" && Buffer.from(iv, "base64").length === 12));
    assert.equal(new Set(ivs).size, 3, "each encrypted field must have a unique nonce");
  } finally {
    await cleanup();
  }
});

test("reading/listing records does not remove them from later persisted writes", async () => {
  const { store, vault, tempDir, cleanup } = await createTestSetup();
  let reopened;
  try {
    await store.create({ id: "mem-1", userId: "user-1", content: "First record", category: "fact" });
    await store.create({ id: "mem-2", userId: "user-1", content: "Second record", category: "fact" });

    assert.equal((await store.get("user-1", "mem-1")).content, "First record");
    assert.equal((await store.list("user-1")).length, 2);

    await store.create({ id: "mem-3", userId: "user-1", content: "Third record", category: "fact" });
    await store.close();

    reopened = new EncryptedMemoryStore({
      dataPath: join(tempDir, "memory.json"),
      vault,
      appName: "buddy-test",
    });
    await reopened.initialize();
    const persisted = await reopened.list("user-1");
    assert.equal(persisted.length, 3);
    assert.deepEqual(new Set(persisted.map((record) => record.id)), new Set(["mem-1", "mem-2", "mem-3"]));
  } finally {
    await reopened?.close();
    await cleanup();
  }
});

test("legacy version-1 records with a shared IV remain readable", async () => {
  const { store, vault, tempDir, cleanup } = await createTestSetup();
  try {
    const userId = "legacy-user";
    const id = "legacy-record";
    const key = randomBytes(32);
    const keyId = `memory-key-buddy-test-${userId}`;
    const timestamp = new Date().toISOString();
    await vault.set({
      id: keyId,
      label: "legacy memory test key",
      secret: key.toString("base64"),
      metadata: { purpose: "memory-encryption", userId },
      createdAt: timestamp,
      updatedAt: timestamp,
    });

    const recordKey = createHash("sha256").update(key).update(userId).update(id).digest();
    const iv = randomBytes(12);
    const encrypt = (value) => {
      const cipher = createCipheriv("aes-256-gcm", recordKey, iv);
      const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
      return { ciphertext: ciphertext.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
    };
    const encryptedContent = encrypt("Legacy encrypted content");
    const encryptedCategory = encrypt("fact");
    const encryptedSource = encrypt("legacy-source");
    const legacy = {
      version: 1,
      records: {
        [`${userId}\u0000${id}`]: {
          id,
          userId,
          content: encryptedContent.ciphertext,
          contentTag: encryptedContent.tag,
          category: encryptedCategory.ciphertext,
          categoryTag: encryptedCategory.tag,
          source: encryptedSource.ciphertext,
          sourceTag: encryptedSource.tag,
          iv: iv.toString("base64"),
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      },
    };
    await writeFile(join(tempDir, "memory.json"), JSON.stringify(legacy), "utf8");
    await store.close();
    await store.initialize();

    const record = await store.get(userId, id);
    assert.equal(record.content, "Legacy encrypted content");
    assert.equal(record.category, "fact");
    assert.equal(record.source, "legacy-source");

    const upgradedFile = JSON.parse(await readFile(join(tempDir, "memory.json"), "utf8"));
    const upgraded = Object.values(upgradedFile.records)[0];
    const upgradedIvs = [upgraded.contentIv, upgraded.categoryIv, upgraded.sourceIv];
    assert.ok(upgradedIvs.every((value) => typeof value === "string"));
    assert.equal(new Set(upgradedIvs).size, 3, "legacy reads must migrate all field nonces");
  } finally {
    await cleanup();
  }
});

test("memory key lookup failures never create or overwrite a replacement key", async () => {
  const tempDir = await mkdtemp(join(tmpdir(), "buddy-key-fail-"));
  try {
    for (const response of [
      { ok: false, error: { code: "locked", message: "Vault is locked" } },
      { ok: true, value: { id: "memory-key", secret: "malformed-key" } },
    ]) {
      let setCalls = 0;
      const vault = {
        get: async () => response,
        set: async () => { setCalls += 1; return { ok: true }; },
      };
      const store = new EncryptedMemoryStore({
        dataPath: join(tempDir, `memory-${setCalls}.json`),
        vault,
        appName: "buddy-test",
      });
      await store.initialize();
      await assert.rejects(
        store.create({ id: "mem-1", userId: "user-1", content: "Do not replace my key", category: "fact" }),
        /locked|invalid|refusing/i,
      );
      assert.equal(setCalls, 0);
      await store.close();
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test("encrypted memory store exports and imports records", async () => {
  const { store, cleanup } = await createTestSetup();
  try {
    await store.create({ id: "mem-1", userId: "user-1", content: "remember this", category: "fact", source: "test" });
    const exported = await store.exportRecords("user-1");
    assert.equal(exported.length, 1);
    assert.equal(exported[0].content, "remember this");

    const target = await (async () => {
      const tempDir = await mkdtemp(join(tmpdir(), "buddy-memory-import-"));
      const dataPath = join(tempDir, "memory.json");
      const vaultDir = join(tempDir, "vault");
      const vaultConfig = { authPath: join(vaultDir, "auth.json"), dirMode: 0o700, fileMode: 0o600 };
      const vault = new FileVault({ appName: "buddy-test" }, vaultConfig);
      const store = new EncryptedMemoryStore({ dataPath, vault, appName: "buddy-test" });
      await store.initialize();
      return { store, cleanup: async () => { await store.close(); await rm(tempDir, { recursive: true, force: true }); } };
    })();

    try {
      const imported = await target.store.importRecords("user-1", exported.map((record) => ({
        id: record.id,
        userId: record.userId,
        content: record.content,
        category: record.category,
        source: record.source,
      })));
      assert.equal(imported.length, 1);
      const got = await target.store.get("user-1", "mem-1");
      assert.ok(got);
      assert.equal(got.content, "remember this");
    } finally {
      await target.cleanup();
    }
  } finally {
    await cleanup();
  }
});
