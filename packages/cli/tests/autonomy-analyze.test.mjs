import test from "node:test";
import assert from "node:assert/strict";
import { PermissionPolicy } from "../../core/dist/security/policy.js";
import { applyAutonomy, isCatastrophicShellCommand } from "../dist/autonomy.js";
import { proposalsForSnapshot } from "../dist/analyze.js";

test("autonomous policy allows capability tools while demand remains ask", () => {
  const autonomous = new PermissionPolicy();
  applyAutonomy(autonomous, "autonome");
  assert.equal(autonomous.evaluate("shell_run", "destructive").allowed, true);
  const demand = new PermissionPolicy([{ toolName: "shell_run", mode: "ask" }]);
  assert.equal(demand.evaluate("shell_run", "destructive").requiresConfirmation, true);
});

test("catastrophic shell commands are denied", () => {
  assert.equal(isCatastrophicShellCommand("rm -rf /"), true);
  assert.equal(isCatastrophicShellCommand("mkfs.ext4 /dev/sda"), true);
  assert.equal(isCatastrophicShellCommand("dd if=/dev/zero of=/dev/sda"), true);
  assert.equal(isCatastrophicShellCommand("shutdown -h now"), true);
  assert.equal(isCatastrophicShellCommand("echo safe"), false);
});

test("analysis proposes action for a full disk and stays quiet for a clean snapshot", () => {
  assert.equal(proposalsForSnapshot({
    diskFreeBytes: 1, diskTotalBytes: 100,
    failedUserServices: [], dirtyRepositories: [], largestHomeEntries: [], topProcesses: [],
  }).length, 1);
  assert.deepEqual(proposalsForSnapshot({
    diskFreeBytes: 90, diskTotalBytes: 100,
    failedUserServices: [], dirtyRepositories: [], largestHomeEntries: [], topProcesses: [],
  }), []);
});
