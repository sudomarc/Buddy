import test from "node:test";
import assert from "node:assert/strict";
import { GoogleProvider, ProviderError } from "../dist/index.js";

const response = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json" },
});

test("google lists known models without guessing pricing", async () => {
  const provider = new GoogleProvider({ baseUrl: "http://127.0.0.1" });
  const models = await provider.listModels();
  assert.ok(models.length > 0);
  assert.ok(models.every((model) => model.pricing === "paid"));
});

test("google normalizes chat completions and tool calls", async () => {
  const provider = new GoogleProvider({
    baseUrl: "http://127.0.0.1",
    apiKey: "test-secret",
    fetchImpl: async (url, init) => {
      assert.match(url, /\/models\/gemini-1\.5-pro:generateContent\?key=test-secret$/);
      const body = JSON.parse(init.body);
      assert.equal(body.contents[0].parts[0].text, "What time is it?");
      return response({
        candidates: [{
          content: {
            parts: [
              { text: "Hello" },
              { function_call: { name: "get_time", args: { timezone: "UTC" } } },
            ],
          },
          finishReason: "STOP",
        }],
        usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 5 },
      });
    },
  });
  const result = await provider.complete({
    model: "gemini-1.5-pro",
    messages: [{ role: "user", content: "What time is it?" }],
    tools: [{ name: "get_time", description: "Read time", parameters: { type: "object" } }],
  });
  assert.equal(result.message.role, "assistant");
  assert.equal(result.message.content, "Hello");
  assert.equal(result.message.toolCalls[0].name, "get_time");
  assert.deepEqual(result.message.toolCalls[0].arguments, { timezone: "UTC" });
  assert.deepEqual(result.usage, { inputTokens: 12, outputTokens: 5 });
});

test("google surfaces provider HTTP errors without leaking credentials", async () => {
  const provider = new GoogleProvider({
    baseUrl: "http://127.0.0.1",
    apiKey: "must-not-appear-in-errors",
    fetchImpl: async () => response({ error: { message: "invalid key" } }, 401),
  });
  await assert.rejects(provider.complete({ model: "gemini-1.5-pro", messages: [{ role: "user", content: "hi" }] }), (error) => {
    assert.ok(error instanceof ProviderError);
    assert.equal(error.status, 401);
    assert.equal(error.message.includes("must-not-appear-in-errors"), false);
    return true;
  });
});
