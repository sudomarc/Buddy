import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PermissionPolicy, ToolRegistry, registerComputerTools } from "@buddy/core";
import { applyComputerMode, computerPermissions, COMPUTER_TOOL_RISK } from "../dist/computer/mode.js";
import { ComputerActionLog, GlobalStop, describeTarget, redact } from "../dist/computer/guard.js";
import { GuardedComputerController } from "../dist/computer/controller.js";
import { createTools } from "../dist/tools.js";

const ctx = { userId: "test" };

function fakeController() {
  const calls = [];
  const record = (name) => async (...args) => { calls.push({ name, args }); return { ok: true }; };
  return {
    calls,
    captureScreen: async () => ({ id: "c", width: 1, height: 1, mimeType: "image/png", base64: "", capturedAt: new Date().toISOString() }),
    movePointer: record("move"),
    clickPointer: record("click"),
    dragPointer: record("drag"),
    scrollPointer: record("scroll"),
    typeText: record("type"),
    pressKeys: record("keys"),
    listWindows: async () => [],
    focusWindow: record("focus"),
    stop() { calls.push({ name: "native-stop" }); },
    reset() { calls.push({ name: "native-reset" }); },
  };
}

async function tempLog() {
  const dir = await mkdtemp(join(tmpdir(), "buddy-computer-"));
  return { dir, log: new ComputerActionLog(join(dir, "computer-actions.log")) };
}

test("libre allows every computer action without per-action confirmation", () => {
  const policy = new PermissionPolicy();
  applyComputerMode(policy, "libre");
  for (const [name, risk] of Object.entries(COMPUTER_TOOL_RISK)) {
    const decision = policy.evaluate(name, risk);
    assert.equal(decision.allowed, true, name);
    assert.equal(decision.requiresConfirmation, false, name);
  }
});

test("demande allows routine and asks for sensitive and destructive", () => {
  const policy = new PermissionPolicy();
  applyComputerMode(policy, "demande");
  assert.equal(policy.evaluate("computer_list_windows", "routine").allowed, true);
  assert.equal(policy.evaluate("computer_focus_window", "routine").allowed, true);
  for (const name of ["computer_move_pointer", "computer_click_pointer", "computer_capture_screen"]) {
    const decision = policy.evaluate(name, "sensitive");
    assert.equal(decision.allowed, false, name);
    assert.equal(decision.requiresConfirmation, true, name);
  }
  assert.equal(policy.evaluate("computer_press_keys", "destructive").requiresConfirmation, true);
});

test("observation refuses every action and allows only read-only listing", () => {
  const policy = new PermissionPolicy();
  applyComputerMode(policy, "observation");
  assert.equal(policy.evaluate("computer_list_windows", "routine").allowed, true);
  for (const name of ["computer_move_pointer", "computer_click_pointer", "computer_drag_pointer",
    "computer_scroll_pointer", "computer_type_text", "computer_press_keys", "computer_focus_window"]) {
    const decision = policy.evaluate(name, COMPUTER_TOOL_RISK[name]);
    assert.equal(decision.allowed, false, name);
    assert.equal(decision.requiresConfirmation, false, name + " must be a hard deny, not an ask");
  }
});

test("every computer tool has a risk and a permission in every mode", () => {
  for (const mode of ["libre", "demande", "observation"]) {
    const names = computerPermissions(mode).map((permission) => permission.toolName).sort();
    assert.deepEqual(names, Object.keys(COMPUTER_TOOL_RISK).sort(), mode);
  }
});

test("createTools registers declared risks and evaluates permissions using registered risks", () => {
  for (const mode of ["libre", "demande", "observation"]) {
    const { tools, policy } = createTools({ computerController: fakeController(), computerMode: mode });
    for (const [name, expectedRisk] of Object.entries(COMPUTER_TOOL_RISK)) {
      const registered = tools.get(name);
      assert.ok(registered, name + " must be registered");
      assert.equal(registered.risk, expectedRisk, name);
      const decision = policy.evaluate(name, registered.risk);
      if (mode === "observation") {
        assert.equal(decision.allowed, name === "computer_list_windows", name);
        assert.equal(decision.requiresConfirmation, false, name);
      } else if (mode === "demande" && expectedRisk !== "routine") {
        assert.equal(decision.requiresConfirmation, true, name);
      } else if (mode === "libre") {
        assert.equal(decision.allowed, true, name);
        assert.equal(decision.requiresConfirmation, false, name);
      } else {
        assert.equal(decision.allowed, true, name);
      }
    }
  }
});

test("createTools without a controller does not expose computer tools", () => {
  const { tools } = createTools({});
  assert.equal(tools.get("computer_click_pointer"), undefined);
});

test("global stop latches and refuses subsequent actions until reset", async () => {
  const { dir, log } = await tempLog();
  try {
    const native = fakeController();
    const stop = new GlobalStop();
    const guarded = new GuardedComputerController(native, stop, log);

    await guarded.clickPointer("left", 1, ctx);
    assert.equal(native.calls.filter((c) => c.name === "click").length, 1);

    guarded.stop();
    assert.equal(stop.isStopped, true);
    assert.ok(native.calls.some((c) => c.name === "native-stop"));

    await assert.rejects(guarded.clickPointer("left", 1, ctx), /stopped/i);
    assert.equal(native.calls.filter((c) => c.name === "click").length, 1, "no click after stop");

    guarded.reset();
    assert.equal(stop.isStopped, false);
    await guarded.clickPointer("left", 1, ctx);
    assert.equal(native.calls.filter((c) => c.name === "click").length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("global stop also refuses when the turn signal is already aborted", async () => {
  const { dir, log } = await tempLog();
  try {
    const native = fakeController();
    const guarded = new GuardedComputerController(native, new GlobalStop(), log);
    const controller = new AbortController();
    controller.abort(new Error("turn cancelled"));
    await assert.rejects(guarded.movePointer({ x: 1, y: 1 }, { userId: "t", signal: controller.signal }), /stopped/i);
    assert.equal(native.calls.filter((c) => c.name === "move").length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("stop listeners are notified once when triggered", () => {
  const stop = new GlobalStop();
  const reasons = [];
  stop.onStop((reason) => reasons.push(reason));
  stop.trigger("first");
  stop.trigger("second");
  assert.deepEqual(reasons, ["first"]);
});

test("journal records every action with action, target, reason and timestamp", async () => {
  const { dir, log } = await tempLog();
  try {
    const native = fakeController();
    const guarded = new GuardedComputerController(native, new GlobalStop(), log);
    await guarded.movePointer({ x: 10, y: 20 }, ctx);
    await guarded.focusWindow("win-42", ctx);

    const lines = (await readFile(join(dir, "computer-actions.log"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
    // Intent is journaled before each action, outcome after: 2 actions, 4 lines.
    assert.equal(lines.length, 4);
    assert.equal(lines[0].tool, "computer_move_pointer");
    assert.equal(lines[0].target, "(10,20)");
    assert.equal(lines[0].decision, "executed");
    assert.equal(lines[0].outcome, "not-run");
    assert.equal(lines[1].outcome, "ok");
    assert.ok(!Number.isNaN(Date.parse(lines[0].timestamp)));
    assert.equal(typeof lines[0].reason, "string");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("journal never contains typed text or key names", async () => {
  const { dir, log } = await tempLog();
  try {
    const native = fakeController();
    const guarded = new GuardedComputerController(native, new GlobalStop(), log);
    const secret = "hunter2-SUPER-SECRET-password";
    await guarded.typeText(secret, ctx);
    await guarded.pressKeys(["CTRL", "V"], ctx);

    const raw = await readFile(join(dir, "computer-actions.log"), "utf8");
    assert.ok(!raw.includes("hunter2"), "typed text must not reach the journal");
    assert.ok(!raw.includes("SUPER-SECRET"), "typed text must not reach the journal");
    assert.ok(raw.includes("length=" + secret.length), "journal records the length only");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("journal records refused actions after a stop", async () => {
  const { dir, log } = await tempLog();
  try {
    const guarded = new GuardedComputerController(fakeController(), new GlobalStop(), log);
    guarded.stop();
    await assert.rejects(guarded.pressKeys(["ENTER"], ctx), /stopped/i);
    const lines = (await readFile(join(dir, "computer-actions.log"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
    assert.equal(lines.at(-1).decision, "stopped");
    assert.equal(lines.at(-1).outcome, "not-run");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("redaction removes secret-looking fragments from error text", () => {
  assert.ok(!redact("failed with password=abc123").includes("abc123"));
  assert.ok(!redact("key sk-ABCDEFGHIJKL leaked").includes("sk-ABCDEFGHIJKL"));
  assert.ok(!redact("key nvapi-ABCDEFGHIJKLMNOP leaked").includes("nvapi-ABCDEFGHIJKLMNOP"));
  assert.ok(!redact("Authorization: Bearer abcdefghijklmnop").includes("abcdefghijklmnop"));
});

test("action is refused when the journal cannot be written (fail closed)", async () => {
  const native = fakeController();
  const brokenLog = { record: async () => { throw new Error("disk full"); } };
  const guarded = new GuardedComputerController(native, new GlobalStop(), brokenLog);
  await assert.rejects(guarded.clickPointer("left", 1, ctx), /journal/);
  assert.equal(native.calls.filter((c) => c.name === "click").length, 0, "no unjournaled action");
});

test("describeTarget never returns typed text", () => {
  const described = describeTarget("computer_type_text", { text: "my secret" });
  assert.ok(!described.includes("my secret"));
  assert.match(described, /length=9/);
});

test("registerComputerTools still validates arguments before the guard runs", async () => {
  const registry = new ToolRegistry();
  const native = fakeController();
  const { dir, log } = await tempLog();
  try {
    registerComputerTools(registry, new GuardedComputerController(native, new GlobalStop(), log));
    await assert.rejects(registry.get("computer_move_pointer").execute({ x: -1, y: 0 }, ctx), TypeError);
    assert.equal(native.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
