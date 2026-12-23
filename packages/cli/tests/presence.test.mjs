import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  appendJournal, briefDue, daemonStatus, generateBrief, installDaemon,
  nextBriefAt, readJournal, readPresenceConfig, systemdUnitContent,
  uninstallDaemon, validBriefTime, writeTasks,
} from "../dist/presence.js";

async function env() {
  const dir = await mkdtemp(join(tmpdir(), "buddy-presence-"));
  return { ...process.env, BUDDY_CONFIG_DIR: join(dir, "config"), HOME: dir, XDG_CONFIG_HOME: join(dir, "xdg"), BUDDY_NO_SYSTEMD: "1", BUDDY_DAEMON_TICK_MS: "300" };
}

test("brief time validation and next brief computation", () => {
  assert.equal(validBriefTime("07:30"), true);
  assert.equal(validBriefTime("24:00"), false);
  assert.equal(validBriefTime("7h30"), false);
  const now = new Date("2026-12-23T08:00:00");
  assert.equal(nextBriefAt("07:30", now).getDate(), 24);
  assert.equal(nextBriefAt("09:00", now).getDate(), 23);
  assert.equal(briefDue({ consent: "granted", briefTime: "07:30" }, now), true);
  assert.equal(briefDue({ consent: "granted", briefTime: "07:30", lastBriefDate: "2026-12-23" }, now), false);
});

test("install requires explicit consent and installs nothing without it", async () => {
  const e = await env();
  await assert.rejects(() => installDaemon({ yes: false }, e), /Consent required/);
  const status = await daemonStatus(e);
  assert.equal(status.consent, "never");
  assert.equal(status.running, false);
});

test("daemon lifecycle: install, status, journal, brief, revoke", async () => {
  const e = await env();
  await writeTasks([{ id: "t1", title: "Revise algebra", done: false, createdAt: new Date().toISOString() }], e);
  const { mode, status } = await installDaemon({ yes: true, briefTime: "07:30" }, e);
  assert.equal(mode, "process");
  assert.equal(status.running, true);
  assert.ok(status.supervisorPid > 0);
  const brief = await generateBrief(e);
  assert.match(brief, /Revise algebra/);
  assert.match(brief, /First small action/);
  const journal = await readJournal(20, e);
  assert.ok(journal.some((j) => j.action === "daemon install"));
  assert.ok(journal.some((j) => j.action === "morning brief"));
  await uninstallDaemon(e);
  const after = await daemonStatus(e);
  assert.equal(after.consent, "revoked");
  const config = await readPresenceConfig(e);
  assert.equal(config.consent, "revoked");
});

test("journal entries are readable and ordered", async () => {
  const e = await env();
  await appendJournal({ action: "a", result: "1" }, e);
  await appendJournal({ action: "b", result: "2", proof: "x" }, e);
  const entries = await readJournal(10, e);
  assert.deepEqual(entries.map((x) => x.action), ["a", "b"]);
});

test("systemd unit restarts on failure and starts with the session", () => {
  const unit = systemdUnitContent();
  assert.match(unit, /Restart=on-failure/);
  assert.match(unit, /WantedBy=default\.target/);
  assert.match(unit, /daemon run/);
});
