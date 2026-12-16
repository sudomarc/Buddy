import test from "node:test";
import assert from "node:assert/strict";
import { AnthropicProvider, ProviderError } from "../dist/index.js";

const response = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json" },
});

test("anthropic lists known models without guessing pricing", async () => {
  const provider = new AnthropicProvider({ baseUrl: "http://127.0.0.1" });
  const models = await provider.listModels();
  assert.ok(models.length > 0);
  assert.ok(models.every((model) => model.pricing === "paid"));
});

test("anthropic normalizes chat completions and tool calls", async () => {
  const provider = new AnthropicProvider({
    baseUrl: "http://127.0.0.1",
    apiKey: "test-secret",
    fetchImpl: async (url, init) => {
      assert.equal(url, "http://127.0.0.1/messages");
      assert.equal(init.headers["x-api-key"], "test-secret");
      const body = JSON.parse(init.body);
      assert.equal(body.model, "claude-3-5-sonnet-20241022");
      assert.equal(body.tools[0].name, "get_time");
      return response({
        content: [
          { type: "text", text: "Hello" },
          { type: "tool_use", id: "call-1", name: "get_time", input: { timezone: "UTC" } },
        ],
        stop_reason: "tool_use",
        usage: { input_tokens: 12, output_tokens: 5 },
      });
    },
  });
  const result = await provider.complete({
    model: "claude-3-5-sonnet-20241022",
    messages: [{ role: "user", content: "What time is it?" }],
    tools: [{ name: "get_time", description: "Read time", parameters: { type: "object" } }],
  });
  assert.equal(result.message.role, "assistant");
  assert.equal(result.message.content, "Hello");
  assert.deepEqual(result.message.toolCalls[0], {
    id: "call-1", name: "get_time", arguments: { timezone: "UTC" },
  });
  assert.deepEqual(result.usage, { inputTokens: 12, outputTokens: 5 });
});

test("anthropic surfaces provider HTTP errors without leaking credentials", async () => {
  const provider = new AnthropicProvider({
    baseUrl: "http://127.0.0.1",
    apiKey: "must-not-appear-in-errors",
    fetchImpl: async () => response({ error: { message: "invalid key" } }, 401),
  });
  await assert.rejects(provider.complete({ model: "m", messages: [{ role: "user", content: "hi" }] }), (error) => {
    assert.ok(error instanceof ProviderError);
    assert.equal(error.status, 401);
    assert.equal(error.message.includes("must-not-appear-in-errors"), false);
    return true;
  });
});
