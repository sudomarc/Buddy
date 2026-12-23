import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCompanionServer, createPairingCode, readCompanion,
  requestApproval, revokeDevice, syncOps,
} from "../dist/companion.js";
import { readTasks } from "../dist/presence.js";

test("pairing, auth, approvals, mission from phone, offline sync, revocation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "buddy-companion-"));
  const env = { ...process.env, BUDDY_CONFIG_DIR: join(dir, "config"), HOME: dir };
  const server = createCompanionServer(env);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await (await fetch(base + "/")).text();
    assert.match(page, /Buddy/);
    assert.equal((await fetch(base + "/api/status")).status, 401);
    const code = await createPairingCode(env);
    const paired = await (await fetch(base + "/api/pair", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "test-phone", code }),
    })).json();
    assert.ok(paired.token);
    const auth = { Authorization: `Bearer ${paired.token}`, "Content-Type": "application/json" };
    assert.match(await (await fetch(base + "/api/status", { headers: auth })).text(), /Daemon:/);
    const approval = await requestApproval("Send the draft mail", env);
    const pending = await (await fetch(base + "/api/approvals", { headers: auth })).json();
    assert.equal(pending.length, 1);
    const decided = await (await fetch(base + "/api/approvals/decide", {
      method: "POST", headers: auth, body: JSON.stringify({ id: approval.id, decision: "approved" }),
    })).json();
    assert.equal(decided.status, "approved");
    const mission = await (await fetch(base + "/api/missions", {
      method: "POST", headers: auth,
      body: JSON.stringify({ goal: "Phone mission", steps: ["shell:echo from-phone"] }),
    })).json();
    assert.ok(mission.missionId);
    const ops = [{ id: "op-1", type: "task-add", payload: { title: "Offline task" } }];
    assert.deepEqual((await syncOps(ops, env)).applied, ["op-1"]);
    assert.deepEqual((await syncOps(ops, env)).skipped, ["op-1"]);
    assert.equal((await readTasks(env)).filter((t) => t.title === "Offline task").length, 1);
    const state = await readCompanion(env);
    assert.equal(JSON.stringify(state).includes(paired.token), false);
    await revokeDevice(paired.deviceId, env);
    assert.equal((await fetch(base + "/api/status", { headers: auth })).status, 401);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
