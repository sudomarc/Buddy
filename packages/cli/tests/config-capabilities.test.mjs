import test from "node:test";
import assert from "node:assert/strict";
import { buildDeclaredCapabilities, mergeDeclaredCapabilities, applyModelCapabilities } from "../dist/config/capabilities.js";

test("buildDeclaredCapabilities always includes chat and only confirmed capabilities", () => {
  assert.deepEqual(buildDeclaredCapabilities({ toolCalling: false, vision: false }), ["chat"]);
  assert.deepEqual(buildDeclaredCapabilities({ toolCalling: true, vision: false }), ["chat", "tool-calling"]);
  assert.deepEqual(buildDeclaredCapabilities({ toolCalling: false, vision: true }), ["chat", "vision"]);
  assert.deepEqual(buildDeclaredCapabilities({ toolCalling: true, vision: true }), ["chat", "tool-calling", "vision"]);
});

test("mergeDeclaredCapabilities preserves unrelated capabilities and adds confirmed ones", () => {
  assert.deepEqual(
    mergeDeclaredCapabilities(["chat"], { toolCalling: true, vision: true }),
    ["chat", "tool-calling", "vision"],
  );
  assert.deepEqual(
    mergeDeclaredCapabilities(["chat", "audio-input"], { toolCalling: false, vision: true }),
    ["chat", "audio-input", "vision"],
  );
  assert.deepEqual(
    mergeDeclaredCapabilities(["chat", "tool-calling"], { toolCalling: true, vision: false }),
    ["chat", "tool-calling"],
  );
});

test("applyModelCapabilities stores capabilities for one exact model without touching others", () => {
  const config = {
    version: 1,
    providers: {
      "example-provider": {
        baseUrl: "https://api.example.test/v1",
        modelCapabilities: {
          "model-a": ["chat"],
        },
      },
    },
  };
  const updated = applyModelCapabilities(config, "example-provider", "model-b", "https://api.example.test/v1", ["chat", "tool-calling", "vision"]);
  assert.deepEqual(updated.providers["example-provider"].modelCapabilities["model-a"], ["chat"]);
  assert.deepEqual(updated.providers["example-provider"].modelCapabilities["model-b"], ["chat", "tool-calling", "vision"]);
  // original untouched
  assert.deepEqual(config.providers["example-provider"].modelCapabilities["model-a"], ["chat"]);
  assert.equal(config.providers["example-provider"].modelCapabilities["model-b"], undefined);
});

test("applyModelCapabilities creates a provider entry when none exists", () => {
  const config = { version: 1 };
  const updated = applyModelCapabilities(config, "openai", "gpt-4o", "https://api.openai.com/v1", ["chat", "tool-calling", "vision"]);
  assert.deepEqual(updated.providers.openai, {
    baseUrl: "https://api.openai.com/v1",
    modelCapabilities: { "gpt-4o": ["chat", "tool-calling", "vision"] },
  });
});

test("applyModelCapabilities rejects empty model id and empty capabilities", () => {
  const config = { version: 1 };
  assert.throws(() => applyModelCapabilities(config, "p", "", "https://api.test/v1", ["chat"]), /Model id/);
  assert.throws(() => applyModelCapabilities(config, "p", "m", "https://api.test/v1", []), /At least one capability/);
});
