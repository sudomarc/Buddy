import test from "node:test";
import assert from "node:assert/strict";
import { formatComputerModelSupportIssue, getComputerModelSupport } from "../dist/computer/model.js";

const provider = {
  id: "openai",
  label: "OpenAI",
  baseUrl: "https://api.openai.com/v1",
  env: [],
  requiresKey: true,
  local: false,
  note: "",
  protocol: "openai-compatible",
  modelCapabilities: {
    "gpt-4o": ["chat", "tool-calling", "vision"],
    "text-only": ["chat"],
    "tools-only": ["chat", "tool-calling"],
  },
};

test("model support requires explicit vision + tool-calling", () => {
  assert.deepEqual(getComputerModelSupport(provider, "gpt-4o"), { ok: true, missing: [], declared: ["chat", "tool-calling", "vision"] });
  assert.equal(getComputerModelSupport(provider, "text-only").ok, false);
  assert.deepEqual(getComputerModelSupport(provider, "text-only").missing, ["vision", "tool-calling"]);
  assert.deepEqual(getComputerModelSupport(provider, "tools-only").missing, ["vision"]);
});

test("missing declaration means unsupported (no inference)", () => {
  assert.equal(getComputerModelSupport(provider, "unknown-model").ok, false);
  assert.deepEqual(getComputerModelSupport(provider, "unknown-model").missing, ["vision", "tool-calling"]);
  assert.equal(getComputerModelSupport(undefined, "gpt-4o").ok, false);
});

test("support issue message is explicit and actionable", () => {
  const msg = formatComputerModelSupportIssue("openai", "gpt-4o-mini", ["vision", "tool-calling"]);
  assert.match(msg, /gpt-4o-mini/);
  assert.match(msg, /vision/);
  assert.match(msg, /tool-calling/);
  assert.match(msg, /modelCapabilities/);
  assert.match(msg, /ne contrôlera pas l.ordinateur/i);
});
