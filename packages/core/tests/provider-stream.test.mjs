import test from 'node:test';
import assert from 'node:assert/strict';
import { OpenAICompatibleProvider, ProviderError } from '../dist/index.js';

const eventStream = (events) => new Response(
  events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''),
  { status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8' } },
);

test('streams text deltas and assembles the final message', async () => {
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://api.example.test/v1',
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://api.example.test/v1/chat/completions');
      assert.equal(JSON.parse(init.body).stream, true);
      return eventStream([
        { choices: [{ delta: { content: 'Hello' } }] },
        { choices: [{ delta: { content: ', world' } }] },
        { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 7, completion_tokens: 3 } },
      ]);
    },
  });

  const deltas = [];
  const result = await provider.stream(
    { model: 'model-a', messages: [{ role: 'user', content: 'hi' }] },
    { onTextDelta: (delta) => deltas.push(delta) },
  );

  assert.deepEqual(deltas, ['Hello', ', world']);
  assert.equal(result.message.role, 'assistant');
  assert.equal(result.message.content, 'Hello, world');
  assert.equal(result.finishReason, 'stop');
  assert.deepEqual(result.usage, { inputTokens: 7, outputTokens: 3 });
});

test('accumulates tool calls that arrive across stream chunks', async () => {
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://api.example.test/v1',
    fetchImpl: async () => eventStream([
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'get_time', arguments: '{"time' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'zone":"UTC"}' } }] } }] },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
    ]),
  });

  const result = await provider.stream({
    model: 'model-a',
    messages: [{ role: 'user', content: 'What time is it?' }],
    tools: [{ name: 'get_time', description: 'Read time', parameters: { type: 'object' } }],
  });

  assert.deepEqual(result.message.toolCalls, [
    { id: 'call_1', name: 'get_time', arguments: { timezone: 'UTC' } },
  ]);
  assert.equal(result.finishReason, 'tool_calls');
});

test('falls back to a normal completion when the endpoint ignores streaming', async () => {
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://api.example.test/v1',
    fetchImpl: async () => new Response(JSON.stringify({
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'plain' } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } }),
  });

  const deltas = [];
  const result = await provider.stream(
    { model: 'model-a', messages: [{ role: 'user', content: 'hi' }] },
    { onTextDelta: (delta) => deltas.push(delta) },
  );

  assert.equal(result.message.content, 'plain');
  assert.deepEqual(deltas, []);
});

test('reports an error carried by the event stream', async () => {
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://api.example.test/v1',
    fetchImpl: async () => eventStream([{ error: { message: 'quota exceeded' } }]),
  });

  await assert.rejects(
    provider.stream({ model: 'model-a', messages: [{ role: 'user', content: 'hi' }] }, {}),
    (error) => {
      assert.ok(error instanceof ProviderError);
      assert.match(error.message, /quota exceeded/);
      return true;
    },
  );
});

test('reports an HTTP failure without leaking the credential', async () => {
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://api.example.test/v1',
    apiKey: 'must-not-appear-in-errors',
    fetchImpl: async () => new Response(JSON.stringify({ error: { message: 'invalid key' } }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    }),
  });

  await assert.rejects(
    provider.stream({ model: 'model-a', messages: [{ role: 'user', content: 'hi' }] }, {}),
    (error) => {
      assert.ok(error instanceof ProviderError);
      assert.equal(error.status, 401);
      assert.equal(error.message.includes('must-not-appear-in-errors'), false);
      return true;
    },
  );
});
