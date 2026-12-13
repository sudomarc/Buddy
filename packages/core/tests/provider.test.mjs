import test from 'node:test';
import assert from 'node:assert/strict';
import { OpenAICompatibleProvider, ProviderError } from '../dist/index.js';

const response = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json' },
});

test('lists model identifiers without inventing pricing', async () => {
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://api.example.test/v1/',
    apiKey: 'test-secret',
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://api.example.test/v1/models');
      assert.equal(init.headers.Authorization, 'Bearer test-secret');
      return response({ data: [{ id: 'model-a' }, { id: 'model-b' }, { owned_by: 'missing-id' }] });
    },
  });
  assert.deepEqual(await provider.listModels(), [
    { id: 'model-a', capabilities: ['chat'], pricing: 'unknown' },
    { id: 'model-b', capabilities: ['chat'], pricing: 'unknown' },
  ]);
});

test('normalizes chat completions and tool calls', async () => {
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://api.example.test/v1',
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://api.example.test/v1/chat/completions');
      const body = JSON.parse(init.body);
      assert.equal(body.model, 'model-a');
      assert.equal(body.tools[0].function.name, 'get_time');
      return response({
        choices: [{
          finish_reason: 'tool_calls',
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'call-1', function: { name: 'get_time', arguments: '{"timezone":"UTC"}' } }],
          },
        }],
        usage: { prompt_tokens: 12, completion_tokens: 5 },
      });
    },
  });
  const result = await provider.complete({
    model: 'model-a',
    messages: [{ role: 'user', content: 'What time is it?' }],
    tools: [{ name: 'get_time', description: 'Read time', parameters: { type: 'object' } }],
  });
  assert.equal(result.message.role, 'assistant');
  assert.deepEqual(result.message.toolCalls[0], {
    id: 'call-1', name: 'get_time', arguments: { timezone: 'UTC' },
  });
  assert.deepEqual(result.usage, { inputTokens: 12, outputTokens: 5 });
});

test('surfaces provider HTTP errors without leaking request credentials', async () => {
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://api.example.test/v1',
    apiKey: 'must-not-appear-in-errors',
    fetchImpl: async () => response({ error: { message: 'invalid key' } }, 401),
  });
  await assert.rejects(provider.listModels(), (error) => {
    assert.ok(error instanceof ProviderError);
    assert.equal(error.status, 401);
    assert.equal(error.message.includes('must-not-appear-in-errors'), false);
    return true;
  });
});
