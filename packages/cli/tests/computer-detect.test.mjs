import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectX11ComputerHost, hasX11Display, isWaylandSession, missingBinaries } from "../dist/computer/detect.js";

function makeBinDir(names) {
  const dir = mkdtempSync(join(tmpdir(), "buddy-bin-"));
  for (const name of names) {
    const p = join(dir, name);
    writeFileSync(p, "#!/bin/sh\nexit 0\n");
    chmodSync(p, 0o755);
  }
  return dir;
}

test("detectX11ComputerHost rejects Wayland sessions", () => {
  const result = detectX11ComputerHost({ XDG_SESSION_TYPE: "wayland", DISPLAY: ":0", PATH: "" });
  assert.equal(result.available, false);
  assert.match(result.reason, /Wayland/i);
});

test("detectX11ComputerHost rejects missing DISPLAY", () => {
  const result = detectX11ComputerHost({ PATH: "" });
  assert.equal(result.available, false);
  assert.match(result.reason, /DISPLAY/i);
});

test("detectX11ComputerHost reports missing binaries", () => {
  const bin = makeBinDir(["xdotool", "wmctrl"]); // missing scrot, yad
  const result = detectX11ComputerHost({ DISPLAY: ":1", PATH: bin });
  assert.equal(result.available, false);
  assert.deepEqual(result.missing, ["scrot", "yad"]);
});

test("detectX11ComputerHost accepts X11 session when required binaries exist", () => {
  const bin = makeBinDir(["xdotool", "wmctrl", "scrot", "yad"]);
  const result = detectX11ComputerHost({ DISPLAY: ":1", XDG_SESSION_TYPE: "x11", PATH: bin });
  assert.equal(result.available, true);
});

test("helper predicates detect Wayland/display", () => {
  assert.equal(isWaylandSession({ WAYLAND_DISPLAY: "wayland-1" }), true);
  assert.equal(isWaylandSession({ XDG_SESSION_TYPE: "x11" }), false);
  assert.equal(hasX11Display({ DISPLAY: ":0" }), true);
  assert.equal(hasX11Display({}), false);
});

test("missingBinaries only reports absent executables", () => {
  const bin = makeBinDir(["xdotool"]);
  assert.deepEqual(missingBinaries(["xdotool", "wmctrl"], { PATH: bin }), ["wmctrl"]);
});
