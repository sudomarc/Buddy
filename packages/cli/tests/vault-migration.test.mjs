import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, stat, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  authFileMode,
  readAuth,
  saveAccount,
} from "../dist/config/store.js";
import { loadVaultAuth } from "../dist/config/vault.js";

async function tempEnv() {
  const directory = await mkdtemp(join(tmpdir(), "buddy-vault-migration-"));
  return { env: { BUDDY_CONFIG_DIR: directory }, directory, cleanup: () => rm(directory, { recursive: true, force: true }) };
}

function fakeVault(initial = {}) {
  const records = new Map(Object.entries(initial));
  return {
    records,
    async storeCredential(credential) { records.set(credential.id, { ...credential }); },
    async getCredential(id) { return records.get(id); },
    async listCredentials() { return [...records.values()].map(({ id, label }) => ({ id, label })); },
  };
}

test("legacy credentials are removed only after every key is read back unchanged from the vault", async () => {
  const { env, directory, cleanup } = await tempEnv();
  try {
    const secret = "legacy-secret-value";
    await saveAccount({
      providerId: "openai", label: "OpenAI", type: "api-key", key: secret,
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
    }, env);
    assert.equal(await authFileMode(env), 0o600);

    const vault = fakeVault();
    const loaded = await loadVaultAuth(vault, env);
    assert.equal(loaded.warning, undefined);
    assert.deepEqual(loaded.migrated, ["openai"]);
    assert.equal(loaded.auth.accounts.openai.key, secret);
    assert.equal(await authFileMode(env), undefined, "plaintext auth.json is removed after verified migration");
    assert.deepEqual((await readAuth(env)).accounts, {});
    assert.equal(vault.records.get("openai").secret, secret);
    assert.equal(await stat(directory).then((value) => value.isDirectory()), true);
  } finally { await cleanup(); }
});

test("legacy credentials remain on disk when an existing OS-keyring key differs", async () => {
  const { env, cleanup } = await tempEnv();
  try {
    const legacySecret = "do-not-overwrite";
    await saveAccount({
      providerId: "openai", label: "OpenAI", type: "api-key", key: legacySecret,
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
    }, env);
    const vaultSecret = "newer-keyring-value";
    const vault = fakeVault({ openai: { id: "openai", label: "OpenAI", secret: vaultSecret } });
    const loaded = await loadVaultAuth(vault, env);
    assert.match(loaded.warning, /legacy credentials could not be migrated/i);
    assert.doesNotMatch(loaded.warning, new RegExp(legacySecret));
    assert.equal(loaded.auth.accounts.openai.key, vaultSecret);
    assert.equal((await readAuth(env)).accounts.openai.key, legacySecret);
    assert.equal(vault.records.get("openai").secret, vaultSecret, "the keyring value is not overwritten");
  } finally { await cleanup(); }
});

test("a failed vault write preserves the plaintext source for recovery and returns a redacted warning", async () => {
  const { env, cleanup } = await tempEnv();
  try {
    const secret = "sensitive-old-key";
    await saveAccount({
      providerId: "custom", label: "Custom", type: "api-key", key: secret,
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
    }, env);
    const vault = {
      async getCredential() { return undefined; },
      async storeCredential() { throw new Error("backend output included " + secret); },
      async listCredentials() { return []; },
    };
    const loaded = await loadVaultAuth(vault, env);
    assert.match(loaded.warning, /legacy credentials could not be migrated/i);
    assert.doesNotMatch(loaded.warning, new RegExp(secret));
    assert.equal((await readAuth(env)).accounts.custom.key, secret);
    assert.deepEqual(loaded.auth.accounts, {});
  } finally { await cleanup(); }
});

test("corrupt legacy auth.json is preserved and never treated as an active credential", async () => {
  const { env, directory, cleanup } = await tempEnv();
  try {
    await writeFile(join(directory, "auth.json"), "{invalid json", "utf8");
    const loaded = await loadVaultAuth(fakeVault(), env);
    assert.match(loaded.warning, /legacy credentials could not be migrated/i);
    assert.equal(await readFile(join(directory, "auth.json"), "utf8"), "{invalid json");
    assert.deepEqual(loaded.auth.accounts, {});
  } finally { await cleanup(); }
});
