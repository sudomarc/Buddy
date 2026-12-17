import test from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chmodSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";

import { resolveDisplayForCli } from "../dist/display.js";
import { runShellCommand } from "../dist/capabilities/shell.js";
import { SHELL_ENV_ALLOWLIST } from "../dist/capabilities/shell.js";

function makeBinDir(entries) {
  const dir = mkdtempSync(join(tmpdir(), "buddy-display-bin-"));
  for (const [name, content, mode] of entries) {
    const p = join(dir, name);
    writeFileSync(p, content);
    chmodSync(p, mode ?? 0o755);
  }
  return dir;
}

function makeSocketDir(numbers) {
  const dir = mkdtempSync(join(tmpdir(), "buddy-display-sockets-"));
  for (const number of numbers) {
    writeFileSync(join(dir, `X${number}`), "");
  }
  return dir;
}

test("resolveDisplayForCli: defined DISPLAY is used as-is, no socket scan", async () => {
  const env = { DISPLAY: ":9", PATH: "" };
  const result = await resolveDisplayForCli({ env });
  assert.equal(result, ":9");
  assert.equal(env.DISPLAY, ":9");
});

test("resolveDisplayForCli: empty DISPLAY is treated as unset", async () => {
  const env = { DISPLAY: "   ", PATH: "" };
  const result = await resolveDisplayForCli({ env });
  assert.equal(result, undefined);
});

test("resolveDisplayForCli: finds first usable socket (X0 alone)", async () => {
  const bin = makeBinDir([
    ["xdotool", "#!/bin/sh\nexit 0\n", 0o755],
  ]);
  const sockets = makeSocketDir([0]);
  const env = { PATH: bin, DISPLAY: undefined };
  const result = await resolveDisplayForCli({ env, x11UnixDir: sockets });
  assert.equal(result, ":0");
  assert.equal(env.DISPLAY, ":0");
  rmSync(sockets, { recursive: true, force: true });
  rmSync(bin, { recursive: true, force: true });
});

test("resolveDisplayForCli: multiple sockets, first usable one wins", async () => {
  const bin = makeBinDir([
    [
      "xdotool",
      "#!/bin/sh\nif [ \"$DISPLAY\" = \":1\" ]; then exit 0; else exit 1; fi\n",
      0o755,
    ],
  ]);
  const sockets = makeSocketDir([0, 1, 2]);
  const env = { PATH: bin };
  const result = await resolveDisplayForCli({ env, x11UnixDir: sockets });
  assert.equal(result, ":1");
  assert.equal(env.DISPLAY, ":1");
  rmSync(sockets, { recursive: true, force: true });
  rmSync(bin, { recursive: true, force: true });
});

test("resolveDisplayForCli: no usable socket returns undefined", async () => {
  const bin = makeBinDir([
    ["xdotool", "#!/bin/sh\nexit 1\n", 0o755],
  ]);
  const sockets = makeSocketDir([0]);
  const env = { PATH: bin };
  const result = await resolveDisplayForCli({ env, x11UnixDir: sockets });
  assert.equal(result, undefined);
  assert.equal(env.DISPLAY, undefined);
  rmSync(sockets, { recursive: true, force: true });
  rmSync(bin, { recursive: true, force: true });
});

test("resolveDisplayForCli: missing X11 unix directory returns undefined", async () => {
  const env = { PATH: "" };
  const result = await resolveDisplayForCli({
    env,
    x11UnixDir: "/tmp/does-not-exist-x11-buddy-fix",
  });
  assert.equal(result, undefined);
});

test("shell_run forwards DISPLAY to the child environment", async () => {
  const saved = process.env.DISPLAY;
  try {
    process.env.DISPLAY = ":0";
    const result = await runShellCommand("printf '%s' \"$DISPLAY\"", {
      cwd: tmpdir(),
      timeoutMs: 5_000,
      maxOutputBytes: 4_096,
    });
    assert.equal(result.stdout.trim(), ":0");
  } finally {
    if (saved === undefined) delete process.env.DISPLAY;
    else process.env.DISPLAY = saved;
  }
});

test("shell_run does not set DISPLAY when process.env.DISPLAY is absent", async () => {
  const saved = process.env.DISPLAY;
  try {
    delete process.env.DISPLAY;
    const result = await runShellCommand("printf '%s' \"$DISPLAY\"", {
      cwd: tmpdir(),
      timeoutMs: 5_000,
      maxOutputBytes: 4_096,
    });
    assert.equal(result.stdout.trim(), "");
  } finally {
    if (saved === undefined) delete process.env.DISPLAY;
    else process.env.DISPLAY = saved;
  }
});

test("SHELL_ENV_ALLOWLIST includes DISPLAY", () => {
  assert.deepEqual(SHELL_ENV_ALLOWLIST, ["PATH", "DISPLAY"]);
});
