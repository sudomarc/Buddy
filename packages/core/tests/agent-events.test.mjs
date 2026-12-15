import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentRuntime, PermissionPolicy, ToolRegistry } from '../dist/index.js';

function createTools() {
  const tools = new ToolRegistry();
  tools.register({
    definition: {
      name: 'get_time',
      description: 'Read time',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
    risk: 'routine',
    async execute() {
      return { time: '2026-01-01T00:00:00.000Z' };
    },
  });
  return tools;
}

test('emits progress events while a turn runs', async () => {
  let calls = 0;
  const provider = {
    id: 'test',
    async listModels() {
      return [];
    },
    async complete() {
      throw new Error('complete() must not be used when streaming is available.');
    },
    async stream(request, handlers) {
      calls += 1;
      if (calls === 1) {
        handlers.onTextDelta?.('partial');
        return {
          message: {
            role: 'assistant',
            content: 'partial answer',
            toolCalls: [{ id: 'call_1', name: 'get_time', arguments: {} }],
          },
          finishReason: 'tool_calls',
          usage: { inputTokens: 5, outputTokens: 2 },
        };
      }
      return {
        message: { role: 'assistant', content: 'the tool said 2026-01-01' },
        finishReason: 'stop',
        usage: { inputTokens: 5, outputTokens: 2 },
      };
    },
  };

  const events = [];
  const runtime = new AgentRuntime(provider, createTools(), new PermissionPolicy([
    { toolName: 'get_time', mode: 'allow', maxAutoApprovedRisk: 'routine' },
  ]));

  await runtime.run({
    userId: 'test-user',
    model: 'model-a',
    messages: [{ role: 'user', content: 'What time is it?' }],
    onEvent: (event) => events.push(event),
  });

  assert.deepEqual(events.map((event) => event.type), [
    'step-start',
    'text-delta',
    'tool-call',
    'tool-result',
    'step-start',
    'final',
  ]);
  const toolResult = events.find((event) => event.type === 'tool-result');
  assert.match(toolResult.content, /2026-01-01/);
  const final = events.find((event) => event.type === 'final');
  assert.deepEqual(final.usage, { inputTokens: 5, outputTokens: 2 });
});

test('uses complete() when the provider cannot stream', async () => {
  let completed = 0;
  const provider = {
    id: 'test',
    async listModels() {
      return [];
    },
    async complete() {
      completed += 1;
      return { message: { role: 'assistant', content: 'done' }, finishReason: 'stop' };
    },
  };

  const events = [];
  const runtime = new AgentRuntime(provider, createTools(), new PermissionPolicy());
  const result = await runtime.run({
    userId: 'test-user',
    model: 'model-a',
    messages: [{ role: 'user', content: 'hi' }],
    onEvent: (event) => events.push(event),
  });

  assert.equal(completed, 1);
  assert.equal(result.message.content, 'done');
  assert.deepEqual(events.map((event) => event.type), ['step-start', 'final']);
});

test('does not emit progress events when no listener is registered', async () => {
  const provider = {
    id: 'test',
    async listModels() {
      return [];
    },
    async complete() {
      return { message: { role: 'assistant', content: 'done' }, finishReason: 'stop' };
    },
    async stream() {
      throw new Error('stream() must not be called without an event listener.');
    },
  };

  const runtime = new AgentRuntime(provider, createTools(), new PermissionPolicy());
  const result = await runtime.run({
    userId: 'test-user',
    model: 'model-a',
    messages: [{ role: 'user', content: 'hi' }],
  });

  assert.equal(result.message.content, 'done');
});
