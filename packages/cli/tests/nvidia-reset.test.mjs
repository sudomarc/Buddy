import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import { BUILTIN_PROVIDERS, findBuiltinProvider } from "../dist/config/catalog.js";
import { listProviders, resolveProviderDefinition } from "../dist/config/active.js";
import { readConfig, writeConfig } from "../dist/config/store.js";
import { loadVaultAuth } from "../dist/config/vault.js";
import { planReset, runReset } from "../dist/reset.js";

async function tempHome() {
  const home = await mkdtemp(join(tmpdir(), "buddy-nvidia-reset-"));
  const env = {
    HOME: home,
    BUDDY_CONFIG_DIR: join(home, ".config", "buddy"),
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_DATA_HOME: join(home, ".local", "share"),
  };
  return { home, env, configDir: env.BUDDY_CONFIG_DIR };
}

function fakeVault(initial = {}) {
  const records = new Map(Object.entries(initial));
  return {
    records,
    async storeCredential(credential) { records.set(credential.id, { ...credential }); },
    async getCredential(id) { return records.get(id); },
    async deleteCredential(id) { return records.delete(id); },
    async listCredentials() { return [...records.values()].map(({ id, label }) => ({ id, label })); },
    async close() {},
  };
}

function captureOutput() {
  let text = "";
  const stream = new Writable({
    write(chunk, _encoding, callback) { text += chunk.toString(); callback(); },
  });
  return { stream, text: () => text };
}

async function exists(path) {
  return stat(path).then(() => true, () => false);
}

test("NVIDIA is an official provider and custom is retired", () => {
  const nvidia = findBuiltinProvider("nvidia");
  assert.ok(nvidia);
  assert.equal(nvidia.label, "NVIDIA");
  assert.equal(nvidia.baseUrl, "https://integrate.api.nvidia.com/v1");
  assert.deepEqual(nvidia.env, ["NVIDIA_API_KEY"]);
  assert.equal(nvidia.requiresKey, true);
  assert.equal(nvidia.defaultModel, "nvidia/nemotron-3.5-super-vl-120b-a12b");
  assert.equal(findBuiltinProvider("custom"), undefined);
  assert.equal(BUILTIN_PROVIDERS.some((provider) => provider.id === "custom"), false);
  assert.equal(listProviders({ version: 1 }).some((provider) => provider.id === "custom"), false);
  assert.equal(resolveProviderDefinition({ version: 1 }, "custom"), undefined);
});

test("a legacy custom config pointing at NVIDIA migrates to the official provider", async () => {
  const { env, configDir } = await tempHome();
  await mkdir(configDir, { recursive: true });
  await writeFile(join(configDir, "config.json"), JSON.stringify({
    version: 1,
    provider: "custom",
    model: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    providers: {
      custom: {
        baseUrl: "https://integrate.api.nvidia.com/v1/",
        modelCapabilities: { "nvidia/nemotron-3.5-super-vl-120b-a12b": ["chat", "tool-calling", "vision"] },
      },
    },
  }), "utf8");

  const config = await readConfig(env);
  assert.equal(config.provider, "nvidia");
  assert.equal(config.model, "nvidia/nemotron-3.5-super-vl-120b-a12b");
  assert.equal(config.providers.custom, undefined);
  assert.equal(config.providers.nvidia.baseUrl, "https://integrate.api.nvidia.com/v1");
  assert.equal(config.pendingCredentialMigration, "custom-to-nvidia");
  assert.match(config.migrationNotices.join(" "), /migré vers le provider officiel NVIDIA/);

  const persisted = JSON.parse(await readFile(join(configDir, "config.json"), "utf8"));
  assert.equal(persisted.provider, "nvidia");
  assert.equal(persisted.providers.custom, undefined);
  assert.equal(persisted.migrationNotices, undefined, "notices are transient, never persisted");
});

test("a legacy custom config pointing elsewhere unconfigures without losing the entry", async () => {
  const { env, configDir } = await tempHome();
  await mkdir(configDir, { recursive: true });
  await writeFile(join(configDir, "config.json"), JSON.stringify({
    version: 1,
    provider: "custom",
    model: "some-model",
    providers: { custom: { baseUrl: "https://provider.example.test/v1", label: "Mine" } },
  }), "utf8");

  const config = await readConfig(env);
  assert.equal(config.provider, undefined);
  assert.equal(config.model, undefined);
  assert.equal(config.providers.custom.baseUrl, "https://provider.example.test/v1", "entry preserved in the file");
  assert.match(config.migrationNotices.join(" "), /a été retiré/);
  assert.equal(listProviders(config).some((provider) => provider.id === "custom"), false);
  assert.equal(resolveProviderDefinition(config, "custom"), undefined);
});

test("the custom credential migrates to NVIDIA in the vault, verified before deletion", async () => {
  const { env } = await tempHome();
  await writeConfig({
    version: 1,
    provider: "nvidia",
    model: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    pendingCredentialMigration: "custom-to-nvidia",
  }, env);
  const vault = fakeVault({
    custom: { id: "custom", label: "Custom endpoint", secret: "nvapi-test-secret", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z" },
  });

  const loaded = await loadVaultAuth(vault, env);
  assert.equal(loaded.auth.accounts.nvidia.key, "nvapi-test-secret");
  assert.equal(loaded.auth.accounts.custom, undefined);
  assert.equal(vault.records.has("custom"), false);
  assert.equal(vault.records.get("nvidia").label, "NVIDIA");
  assert.ok(loaded.migrated.includes("custom->nvidia"));
  assert.equal((await readConfig(env)).pendingCredentialMigration, undefined, "flag cleared after migration");
});

test("a custom credential for another endpoint stays intact and is signalled", async () => {
  const { env } = await tempHome();
  await writeConfig({
    version: 1,
    providers: { custom: { baseUrl: "https://provider.example.test/v1" } },
  }, env);
  const vault = fakeVault({
    custom: { id: "custom", label: "Custom endpoint", secret: "keep-me", createdAt: "", updatedAt: "" },
  });

  const loaded = await loadVaultAuth(vault, env);
  assert.equal(loaded.auth.accounts.custom.key, "keep-me");
  assert.equal(vault.records.get("custom").secret, "keep-me");
  assert.match(loaded.warning, /conservé intact/);
});

async function seedState(home, env) {
  const configDir = env.BUDDY_CONFIG_DIR;
  await mkdir(join(configDir, "briefs"), { recursive: true });
  await writeFile(join(configDir, "config.json"), JSON.stringify({ version: 1, provider: "nvidia" }), "utf8");
  await writeFile(join(configDir, "memory.enc.json"), "{}", "utf8");
  await writeFile(join(configDir, "journal.jsonl"), "{}\n", "utf8");
  await writeFile(join(configDir, "missions.json"), "[]", "utf8");
  await writeFile(join(configDir, "connectors.json"), "{}", "utf8");
  await writeFile(join(configDir, "companion.json"), "{}", "utf8");
  await mkdir(join(home, ".config", "systemd", "user"), { recursive: true });
  await writeFile(join(home, ".config", "systemd", "user", "buddy.service"), "[Service]\n", "utf8");
  await mkdir(join(home, ".buddy", "cli"), { recursive: true });
  await writeFile(join(home, ".buddy", "cli", "operations.json"), "{}", "utf8");
  const localAi = join(home, ".local", "share", "buddy", "local-ai");
  await mkdir(join(localAi, "models"), { recursive: true });
  await writeFile(join(localAi, "models", "model.gguf"), "fake-model", "utf8");
  const witness = join(home, "witness.txt");
  await writeFile(witness, "do not delete", "utf8");
  return { configDir, localAi, witness };
}

test("reset --dry-run lists exact paths and touches nothing", async () => {
  const { home, env } = await tempHome();
  const { configDir, localAi, witness } = await seedState(home, env);
  const out = captureOutput();
  let vaultOpened = false;

  const code = await runReset({
    yes: false, dryRun: true, keepLocalAi: false, env, output: out.stream,
    vaultFactory: async () => { vaultOpened = true; return fakeVault(); },
  });

  assert.equal(code, 0);
  assert.match(out.text(), /Dry-run : rien n'a été supprimé/);
  assert.ok(out.text().includes(configDir));
  assert.ok(out.text().includes(localAi));
  assert.equal(vaultOpened, false, "dry-run does not even open the vault");
  assert.equal(await exists(join(configDir, "config.json")), true);
  assert.equal(await exists(join(localAi, "models", "model.gguf")), true);
  assert.equal(await readFile(witness, "utf8"), "do not delete");
});

test("reset --yes erases Buddy state, vault credentials, and preserves outside files", async () => {
  const { home, env } = await tempHome();
  const { configDir, localAi, witness } = await seedState(home, env);
  const out = captureOutput();
  const vault = fakeVault({
    nvidia: { id: "nvidia", label: "NVIDIA", secret: "nvapi-test", createdAt: "", updatedAt: "" },
    custom: { id: "custom", label: "Custom endpoint", secret: "old", createdAt: "", updatedAt: "" },
  });

  const code = await runReset({
    yes: true, dryRun: false, keepLocalAi: false, env, output: out.stream,
    vaultFactory: async () => vault,
  });

  assert.equal(code, 0, out.text());
  assert.equal(await exists(configDir), false);
  assert.equal(await exists(join(home, ".config", "systemd", "user", "buddy.service")), false);
  assert.equal(await exists(join(home, ".buddy", "cli")), false);
  assert.equal(await exists(localAi), false);
  assert.equal(vault.records.size, 0);
  assert.equal(await readFile(witness, "utf8"), "do not delete");
  assert.match(out.text(), /paramètres d'usine/);
  assert.deepEqual(await readConfig(env), { version: 1 }, "first launch after reset is a fresh state");
});

test("reset --keep-local-ai keeps the downloaded model and removes the rest", async () => {
  const { home, env } = await tempHome();
  const { configDir, localAi, witness } = await seedState(home, env);
  const out = captureOutput();

  const code = await runReset({
    yes: true, dryRun: false, keepLocalAi: true, env, output: out.stream,
    vaultFactory: async () => fakeVault(),
  });

  assert.equal(code, 0, out.text());
  assert.equal(await exists(configDir), false);
  assert.equal(await readFile(join(localAi, "models", "model.gguf"), "utf8"), "fake-model");
  assert.equal(await readFile(witness, "utf8"), "do not delete");
  assert.match(out.text(), /IA locale conservée/);
});

test("reset refuses without the exact RESET confirmation", async () => {
  const { home, env } = await tempHome();
  const { configDir } = await seedState(home, env);
  const out = captureOutput();
  const input = new PassThrough();
  input.isTTY = true;
  setTimeout(() => input.write("non\n"), 20);

  const code = await runReset({
    yes: false, dryRun: false, keepLocalAi: false, env, output: out.stream, input,
    vaultFactory: async () => fakeVault(),
  });

  assert.equal(code, 1);
  assert.match(out.text(), /Reset annulé/);
  assert.equal(await exists(join(configDir, "config.json")), true);
});

test("reset never follows a symlink out of the Buddy directories", async () => {
  const { home, env } = await tempHome();
  const { configDir, witness } = await seedState(home, env);
  const outside = join(home, "outside");
  await mkdir(outside, { recursive: true });
  await writeFile(join(outside, "precious.txt"), "precious", "utf8");
  await symlink(outside, join(configDir, "linked-outside"));
  const out = captureOutput();

  const code = await runReset({
    yes: true, dryRun: false, keepLocalAi: false, env, output: out.stream,
    vaultFactory: async () => fakeVault(),
  });

  assert.equal(code, 0, out.text());
  assert.equal(await readFile(join(outside, "precious.txt"), "utf8"), "precious");
  assert.equal(await readFile(witness, "utf8"), "do not delete");
});

test("reset plan refuses dangerous paths", async () => {
  const { home } = await tempHome();
  await assert.rejects(
    planReset({ HOME: home, BUDDY_CONFIG_DIR: home }, false),
    /not a Buddy state directory/,
  );
  await assert.rejects(
    planReset({ HOME: home, BUDDY_CONFIG_DIR: "/" }, false),
    /not a Buddy state directory/,
  );
});
