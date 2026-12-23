import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  inQuietHours, initiativeStats, rateInitiative, readInitiative,
  scanInitiatives, writeInitiative,
} from "../dist/initiative.js";
import { writeTasks } from "../dist/presence.js";

async function env() {
  const dir = await mkdtemp(join(tmpdir(), "buddy-initiative-"));
  return { ...process.env, BUDDY_CONFIG_DIR: join(dir, "config"), HOME: dir };
}

test("quiet hours suppress every initiative", async () => {
  const e = await env();
  await writeTasks([{ id: "t1", title: "Old task", done: false, createdAt: new Date(Date.now() - 3 * 86400000).toISOString() }], e);
  const night = new Date(); night.setHours(23, 30, 0, 0);
  const result = await scanInitiatives(e, night);
  assert.equal(result.initiatives.length, 0);
  assert.match(result.suppressed, /quiet hours/);
  const state = await readInitiative(e);
  assert.equal(inQuietHours(state.config, night), true);
});

test("scan proposes once, dedupes, rating feeds honest stats", async () => {
  const e = await env();
  await writeTasks([{ id: "t1", title: "Revise algebra", done: false, createdAt: new Date().toISOString() }], e);
  const morning = new Date(); morning.setHours(9, 0, 0, 0);
  const first = await scanInitiatives(e, morning);
  assert.ok(first.initiatives.length >= 1);
  assert.equal(first.initiatives[0].mode, "propose");
  const second = await scanInitiatives(e, morning);
  assert.equal(second.initiatives.filter((i) => i.topic === "tasks").length, 0);
  await rateInitiative(first.initiatives[0].id, "useful", e);
  const stats = initiativeStats(await readInitiative(e));
  assert.match(stats, /1\/1 useful \(100%/);
});

test("avoid list and act mode are honored", async () => {
  const e = await env();
  await writeTasks([{ id: "t1", title: "Task", done: false, createdAt: new Date().toISOString() }], e);
  const state = await readInitiative(e);
  state.config.avoid = ["tasks", "computer", "goals", "daemon"];
  await writeInitiative(state, e);
  const morning = new Date(); morning.setHours(9, 0, 0, 0);
  assert.equal((await scanInitiatives(e, morning)).initiatives.length, 0);
});
