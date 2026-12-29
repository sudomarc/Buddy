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

test("catastrophic denylist catches split/long flags and other destroyers, spares mentions and /tmp", () => {
  for (const cmd of [
    "rm -r -f /", "rm --recursive --force /", "sudo rm -rf /home", "rm -rf ~",
    "find / -delete", "wipefs -a /dev/sda", "shred /dev/nvme0n1", "init 0",
    "chmod -R 000 /", "echo ok; shutdown now", "cat img > /dev/sda",
  ]) assert.equal(isCatastrophicShellCommand(cmd), true, cmd);
  for (const cmd of [
    "echo shutdown", "rm -rf /tmp/foo", "rm -rf ./build", "rm file.txt",
    "find . -name '*.log' -delete", "chmod -R 755 ./dist", "grep -r shutdown docs",
  ]) assert.equal(isCatastrophicShellCommand(cmd), false, cmd);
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
