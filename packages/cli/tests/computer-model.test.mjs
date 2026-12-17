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
  assert.deepEqual(getComputerModelSupport(provider, "gpt-4o"), { ok: true, missing: [], declared: ["chat", "tool-calling", "vision"], unsupported: [] });
  assert.equal(getComputerModelSupport(provider, "text-only").ok, false);
  assert.deepEqual(getComputerModelSupport(provider, "text-only").missing, ["vision", "tool-calling"]);
  assert.deepEqual(getComputerModelSupport(provider, "tools-only").missing, ["vision"]);
});

test("missing declaration means unsupported (no inference)", () => {
  assert.equal(getComputerModelSupport(provider, "unknown-model").ok, false);
  assert.deepEqual(getComputerModelSupport(provider, "unknown-model").missing, ["vision", "tool-calling"]);
  assert.deepEqual(getComputerModelSupport(provider, "unknown-model").unsupported, []);
  assert.equal(getComputerModelSupport(undefined, "gpt-4o").ok, false);
  assert.deepEqual(getComputerModelSupport(undefined, "gpt-4o").unsupported, []);
});

test("known text-only Nemotron Lightning cannot be declared vision-capable", () => {
  const lightningProvider = {
    ...provider,
    modelCapabilities: {
      "nvidia/nemotron-3.5-lightning-30b-a3b": ["chat", "tool-calling", "vision"],
    },
  };
  const support = getComputerModelSupport(lightningProvider, "nvidia/nemotron-3.5-lightning-30b-a3b");
  assert.equal(support.ok, false);
  assert.deepEqual(support.missing, ["vision"]);
  assert.deepEqual(support.unsupported, ["vision"]);
  assert.match(support.limitation, /text-only/i);
  const message = formatComputerModelSupportIssue(
    "custom",
    "nvidia/nemotron-3.5-lightning-30b-a3b",
    support.missing,
  );
  assert.match(message, /nemotron-3.5-super-vl-120b-a12b/i);
});

test("support issue message is explicit and actionable", () => {
  const msg = formatComputerModelSupportIssue("openai", "gpt-4o-mini", ["vision", "tool-calling"]);
  assert.match(msg, /openai\/gpt-4o-mini/);
  assert.match(msg, /vision/);
  assert.match(msg, /tool-calling/);
  assert.match(msg, /modelCapabilities/);
  assert.match(msg, /ne contrôlera pas l'ordinateur/);
});
