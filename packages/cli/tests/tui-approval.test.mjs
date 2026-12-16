import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { KeyReader } from "../dist/tui/keys.js";
import { promptToolApproval } from "../dist/tui/prompt.js";

function makePrompt(input, output, keys) {
  return {
    input,
    output: { write: (value) => { output.value += value; } },
    styler: { danger: (value) => value, muted: (value) => value },
    interactive: true,
    keys,
  };
}

test("terminal approval requires an explicit y and Enter", async () => {
  const input = new EventEmitter();
  const output = { value: "" };
  const keys = new KeyReader(input);
  const pending = promptToolApproval("fs_read", { path: "README.md" }, makePrompt(input, output, keys));
  input.emit("data", "y\n");
  assert.equal(await pending, true);
  assert.match(output.value, /Read file/);
  assert.match(output.value, /path: "README.md"/);
  assert.match(output.value, /exact call only/i);
  keys.close();
});

test("approval previews mask credential-like arguments without hiding ordinary inputs", async () => {
  const input = new EventEmitter();
  const output = { value: "" };
  const keys = new KeyReader(input);
  const pending = promptToolApproval(
    "fs_read",
    { path: "README.md", apiKey: "never-print-this" },
    makePrompt(input, output, keys),
  );
  input.emit("data", "n\n");
  assert.equal(await pending, false);
  assert.match(output.value, /Read file/);
  assert.match(output.value, /path: "README.md"/);
  assert.match(output.value, /api Key: \[hidden\]/);
  assert.equal(output.value.includes("never-print-this"), false);
  keys.close();
});

test("terminal approval denies when the answer is not y", async () => {
  const input = new EventEmitter();
  const output = { value: "" };
  const keys = new KeyReader(input);
  const pending = promptToolApproval("fs_read", { path: "README.md" }, makePrompt(input, output, keys));
  input.emit("data", "n\n");
  assert.equal(await pending, false);
  keys.close();
});

test("non-interactive approval is denied", async () => {
  const input = new EventEmitter();
  const output = { value: "" };
  const keys = new KeyReader(input);
  const options = makePrompt(input, output, keys);
  options.interactive = false;
  assert.equal(await promptToolApproval("fs_read", { path: "README.md" }, options), false);
  keys.close();
});

test("aborting a pending key read releases the reader for the next prompt", async () => {
  const input = new EventEmitter();
  const keys = new KeyReader(input);
  const controller = new AbortController();
  const pending = keys.next(controller.signal);
  controller.abort(new Error("cancelled"));
  await assert.rejects(pending, /cancelled/);

  const next = keys.next();
  input.emit("data", "y");
  assert.equal((await next).char, "y");
  keys.close();
});

test("screenshot approval explicitly discloses provider transmission", async () => {
  const input = new EventEmitter();
  const output = { value: "" };
  const keys = new KeyReader(input);
  const pending = promptToolApproval("computer_capture_screen", {}, makePrompt(input, output, keys));
  input.emit("data", "n\n");
  assert.equal(await pending, false);
  assert.match(output.value, /sends the image to the configured model provider/i);
  assert.match(output.value, /no additional arguments/i);
  keys.close();
});

test("computer action approval identifies the real desktop effect", async () => {
  const input = new EventEmitter();
  const output = { value: "" };
  const keys = new KeyReader(input);
  const pending = promptToolApproval("computer_click_pointer", { button: "left" }, makePrompt(input, output, keys));
  input.emit("data", "n\n");
  assert.equal(await pending, false);
  assert.match(output.value, /real action on your desktop/i);
  keys.close();
});
