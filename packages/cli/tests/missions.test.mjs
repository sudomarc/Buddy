import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getMission, missionReport, planMission, runMission, writeMissions } from "../dist/missions.js";

async function env() {
  const dir = await mkdtemp(join(tmpdir(), "buddy-missions-"));
  return { ...process.env, BUDDY_CONFIG_DIR: join(dir, "config"), HOME: dir };
}

test("mission plans with criteria, runs parallel steps, verifies with proofs", async () => {
  const e = await env();
  const mission = await planMission("audit", ["shell:echo one", "shell:echo two", "memory:conakry"], {}, e);
  assert.equal(mission.steps[0].criterion, "exit code 0");
  const done = await runMission(mission.id, e);
  assert.equal(done.status, "done");
  assert.ok(done.steps.every((s) => s.status === "verified" && s.proof));
  assert.match(missionReport(done), /Unverified claims: none/);
});

test("blocker is reported, dependents skipped, rest continues", async () => {
  const e = await env();
  const mission = await planMission("mixed", ["shell:exit 3", "shell:echo after", "shell:echo independent"], { sequential: false }, e);
  mission.steps[1].dependsOn = ["s1"];
  await writeMissions([mission], e);
  const done = await runMission(mission.id, e);
  assert.equal(done.steps[0].status, "failed");
  assert.equal(done.steps[1].status, "skipped");
  assert.equal(done.steps[2].status, "verified");
  assert.equal(done.status, "blocked");
});

test("budget stops cleanly and resume after crash completes", async () => {
  const e = await env();
  const mission = await planMission("budget", ["shell:echo a", "shell:echo b"], { budgetSteps: 1 }, e);
  const done = await runMission(mission.id, e);
  assert.equal(done.status, "budget-exceeded");
  // simulate crash: a step left running, mission running
  const crashed = await planMission("resume", ["shell:echo resumed"], {}, e);
  crashed.status = "running";
  crashed.steps[0].status = "running";
  const all = [done, crashed];
  await writeMissions(all, e);
  const resumed = await runMission(crashed.id, e);
  assert.equal(resumed.status, "done");
  assert.equal((await getMission(crashed.id, e)).steps[0].status, "verified");
});

test("catastrophic shell step is refused, never executed", async () => {
  const e = await env();
  const mission = await planMission("danger", ["shell:rm -rf /"], {}, e);
  const done = await runMission(mission.id, e);
  assert.equal(done.steps[0].status, "failed");
  assert.match(done.steps[0].error, /catastrophic/);
});
