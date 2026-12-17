import test from "node:test";
import assert from "node:assert/strict";
import { readConfig, writeConfig } from "../dist/config/store.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function tempEnv() {
  const dir = await mkdtemp(join(tmpdir(), "buddy-consent-"));
  return { dir, env: { ...process.env, BUDDY_CONFIG_DIR: dir } };
}

test("computer consent is persisted and not asked again once present", async () => {
  const { dir, env } = await tempEnv();
  try {
    await writeConfig({ version: 1, computer: { mode: "demande", consent: { status: "granted", decidedAt: "2026-01-01T00:00:00.000Z", version: 1, scope: "x11-local" } } }, env);
    const config = await readConfig(env);
    assert.equal(config.computer?.consent?.status, "granted");
    assert.equal(config.computer?.mode, "demande");
    // Simulate second launch: consent already present => decision remains unchanged.
    const config2 = await readConfig(env);
    assert.deepEqual(config2.computer?.consent, config.computer?.consent);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("denied consent is persisted", async () => {
  const { dir, env } = await tempEnv();
  try {
    await writeConfig({ version: 1, computer: { mode: "demande", consent: { status: "denied", decidedAt: "2026-01-01T00:00:00.000Z", version: 1, scope: "x11-local" } } }, env);
    const config = await readConfig(env);
    assert.equal(config.computer?.consent?.status, "denied");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("invalid consent is rejected", async () => {
  const { dir, env } = await tempEnv();
  try {
    await assert.rejects(() => writeConfig({ version: 1, computer: { mode: "demande", consent: { status: "maybe" } } }, env), /computer\.consent/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
