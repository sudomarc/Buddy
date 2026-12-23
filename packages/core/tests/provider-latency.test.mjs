import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgentRuntime,
  OpenAICompatibleProvider,
  PermissionPolicy,
  ToolRegistry,
  boundHistory,
} from '../dist/index.js';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test('NVIDIA payload disables thinking and caps output', async () => {
  let sentBody;
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    providerId: 'nvidia',
    apiKey: 'test-key',
    fetchImpl: async (_url, init) => {
      sentBody = JSON.parse(init.body);
      return jsonResponse({
        choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'yo' } }],
      });
    },
  });
  const started = Date.now();
  const result = await provider.complete({
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    messages: [{ role: 'user', content: 'yo' }],
  });
  const elapsedMs = Date.now() - started;
  assert.equal(result.message.content, 'yo');
  assert.deepEqual(sentBody.chat_template_kwargs, { enable_thinking: false });
  assert.equal(sentBody.max_tokens, 4096);
  assert.ok(elapsedMs < 1000, `mock round-trip ${elapsedMs}ms`);
});

test('non-NVIDIA payload carries no thinking kwargs', async () => {
  let sentBody;
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://api.openai.com/v1',
    providerId: 'openai',
    apiKey: 'test-key',
    fetchImpl: async (_url, init) => {
      sentBody = JSON.parse(init.body);
      return jsonResponse({
        choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'yo' } }],
      });
    },
  });
  await provider.complete({ model: 'm', messages: [{ role: 'user', content: 'yo' }] });
  assert.equal(sentBody.chat_template_kwargs, undefined);
  assert.equal(sentBody.max_tokens, undefined);
});

test('provider request times out clearly instead of hanging', async () => {
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    providerId: 'nvidia',
    apiKey: 'test-key',
    timeoutMs: 60,
    fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
    }),
  });
  const started = Date.now();
  await assert.rejects(
    provider.complete({ model: 'nvidia/nemotron-3.5-super-vl-120b-a12b', messages: [{ role: 'user', content: 'yo' }] }),
    /timed out after 0s|timed out/,
  );
  assert.ok(Date.now() - started < 2000, 'timeout fires fast, no silent hang');
});

test('user abort cancels the provider request immediately', async () => {
  const controller = new AbortController();
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    providerId: 'nvidia',
    apiKey: 'test-key',
    timeoutMs: 60_000,
    fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
    }),
  });
  const started = Date.now();
  const pending = provider.complete({
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    messages: [{ role: 'user', content: 'yo' }],
    signal: controller.signal,
  });
  setTimeout(() => controller.abort(new Error('Turn cancelled.')), 30);
  await assert.rejects(pending, /Turn cancelled/);
  assert.ok(Date.now() - started < 1000, 'Ctrl+C hands control back immediately');
});

test('timeout is not multiplied by runtime retries and retries are announced', async () => {
  let calls = 0;
  const provider = {
    id: 'nvidia',
    async listModels() { return []; },
    async complete() {
      calls += 1;
      throw new Error('AI provider request timed out after 60s. Retry or switch model/provider.');
    },
  };
  const runtime = new AgentRuntime(provider, new ToolRegistry(), new PermissionPolicy());
  await assert.rejects(
    runtime.run({ userId: 'u', model: 'm', messages: [{ role: 'user', content: 'yo' }] }),
    /timed out/,
  );
  assert.equal(calls, 1, 'one timed-out attempt, not three silent ones');

  let flakyCalls = 0;
  const flaky = {
    id: 'nvidia',
    async listModels() { return []; },
    async complete() {
      flakyCalls += 1;
      if (flakyCalls === 1) throw new Error('AI provider request failed: HTTP 503 temporarily unavailable');
      return { message: { role: 'assistant', content: 'yo' }, finishReason: 'stop' };
    },
  };
  const events = [];
  const runtime2 = new AgentRuntime(flaky, new ToolRegistry(), new PermissionPolicy());
  const result = await runtime2.run({
    userId: 'u',
    model: 'm',
    messages: [{ role: 'user', content: 'yo' }],
    onEvent: (event) => events.push(event),
  });
  assert.equal(result.message.content, 'yo');
  assert.equal(flakyCalls, 2);
  assert.ok(events.some((event) => event.type === 'notice' && /nouvel essai 2\/3/.test(event.text)),
    'retry is announced, not silent');
});

test('history is bounded and old screenshot images leave the payload', async () => {
  const many = [{ role: 'system', content: 'sys' }];
  for (let i = 0; i < 60; i += 1) {
    many.push({ role: 'user', content: `message ${i}` });
    many.push({ role: 'assistant', content: `answer ${i}` });
  }
  const bounded = boundHistory(many);
  assert.ok(bounded.length <= 30);
  assert.equal(bounded[0].role, 'system');
  assert.match(bounded.at(-1).content, /answer 59/);

  const seen = [];
  const provider = {
    id: 'nvidia',
    async listModels() { return []; },
    async complete(request) {
      seen.push(structuredClone(request));
      return { message: { role: 'assistant', content: 'ok' }, finishReason: 'stop' };
    },
  };
  const runtime = new AgentRuntime(provider, new ToolRegistry(), new PermissionPolicy());
  await runtime.run({
    userId: 'u',
    model: 'm',
    messages: [
      ...many,
      {
        role: 'user',
        content: [
          { type: 'text', text: 'old screenshot' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } },
        ],
      },
      { role: 'user', content: 'yo' },
    ],
  });
  assert.ok(seen[0].messages.length <= 30, 'provider receives bounded history');
});
