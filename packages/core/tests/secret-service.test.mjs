import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { tmpdir } from "node:os";
import { createBestVault } from "../dist/index.js";

test("Linux Secret Service vault stores, reads, lists and deletes credentials without mutating secret bytes", async (t) => {
  if (process.platform !== "linux") { t.skip("native Secret Service adapter is Linux-only"); return; }
  const previousPath = process.env.PATH;
  const previousBackend = process.env.BUDDY_VAULT_BACKEND;
  const previousStore = process.env.BUDDY_FAKE_SECRET_STORE;
  const directory = await mkdtemp(join(tmpdir(), "buddy-secret-tool-"));
  const bin = join(directory, "bin");
  await import("node:fs/promises").then(({ mkdir }) => mkdir(bin));
  const executable = join(bin, "secret-tool");
  await writeFile(executable, "#!/usr/bin/env node\nimport fs from 'node:fs';\nconst dbPath = process.env.BUDDY_FAKE_SECRET_STORE;\nconst [command, ...args] = process.argv.slice(2);\nconst load = () => { try { return JSON.parse(fs.readFileSync(dbPath, 'utf8')); } catch { return []; } };\nconst save = (records) => fs.writeFileSync(dbPath, JSON.stringify(records));\nconst pairs = (values) => { const result = {}; for (let i = 0; i + 1 < values.length; i += 2) result[values[i]] = values[i + 1]; return result; };\nconst matches = (record, wanted) => Object.entries(wanted).every(([key, value]) => record.attributes[key] === value);\nif (command === '--version') { process.stdout.write('fake-secret-tool 1.0\\n'); process.exit(0); }\nconst records = load();\nif (command === 'store') {\n  const labelIndex = args.indexOf('--label');\n  const label = args[labelIndex + 1];\n  const attributes = pairs(args.slice(labelIndex + 2));\n  const secret = fs.readFileSync(0, 'utf8');\n  const oldIndex = records.findIndex((record) => matches(record, { application: attributes.application, provider: attributes.provider }));\n  const record = { id: attributes.provider, label, attributes, secret };\n  if (oldIndex >= 0) records[oldIndex] = record; else records.push(record);\n  save(records); process.exit(0);\n}\nif (command === 'lookup') {\n  const wanted = pairs(args);\n  const record = records.find((item) => matches(item, wanted));\n  if (!record) process.exit(1);\n  process.stdout.write(record.secret + '\\n'); process.exit(0);\n}\nif (command === 'clear') {\n  const wanted = pairs(args);\n  const remaining = records.filter((item) => !matches(item, wanted));\n  if (remaining.length === records.length) process.exit(1);\n  save(remaining); process.exit(0);\n}\nif (command === 'search') {\n  const values = args.filter((value) => value !== '--all' && value !== '--unlock');\n  const wanted = pairs(values);\n  const found = records.filter((item) => matches(item, wanted));\n  if (found.length === 0) process.exit(1);\n  for (const record of found) {\n    process.stdout.write('[' + record.id + ']\\n');\n    process.stdout.write('label = ' + record.label + '\\n');\n    process.stdout.write('secret = ' + record.secret + '\\n');\n    for (const [key, value] of Object.entries(record.attributes)) process.stdout.write('attribute.' + key + ' = ' + value + '\\n');\n    process.stdout.write('\\n');\n  }\n  process.exit(0);\n}\nprocess.exit(2);\n", "utf8");
  await chmod(executable, 0o755);
  const storePath = join(directory, "secrets.json");
  process.env.PATH = bin + delimiter + (previousPath ?? "");
  delete process.env.BUDDY_VAULT_BACKEND;
  process.env.BUDDY_FAKE_SECRET_STORE = storePath;
  let vault;
  try {
    vault = await createBestVault({ appName: "buddy", serviceName: "buddy-credentials" });
    const secret = "  key-with-trailing-spaces  ";
    const now = new Date().toISOString();
    const stored = await vault.set({
      id: "openai", label: "OpenAI", secret, metadata: { provider: "openai" }, createdAt: now, updatedAt: now,
    });
    assert.equal(stored.ok, true);
    const retrieved = await vault.get("openai");
    assert.equal(retrieved.ok, true);
    assert.equal(retrieved.value.secret, secret);
    assert.equal(retrieved.value.label, "OpenAI");
    const listed = await vault.list();
    assert.deepEqual(listed.value, [{ id: "openai", label: "OpenAI" }]);
    const deleted = await vault.delete("openai");
    assert.equal(deleted.value, true);
    assert.equal((await vault.get("openai")).value, undefined);
    assert.deepEqual((await vault.list()).value, []);
    const db = JSON.parse(await readFile(storePath, "utf8"));
    assert.equal(db.length, 0, "the vault health-check item and credential are removed");
  } finally {
    await vault?.close();
    await rm(directory, { recursive: true, force: true });
    if (previousPath === undefined) delete process.env.PATH; else process.env.PATH = previousPath;
    if (previousBackend === undefined) delete process.env.BUDDY_VAULT_BACKEND; else process.env.BUDDY_VAULT_BACKEND = previousBackend;
    if (previousStore === undefined) delete process.env.BUDDY_FAKE_SECRET_STORE; else process.env.BUDDY_FAKE_SECRET_STORE = previousStore;
  }
});
