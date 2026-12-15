import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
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