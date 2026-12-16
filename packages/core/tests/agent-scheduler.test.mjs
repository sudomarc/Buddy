import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentRuntime, createTaskScheduler, TaskScheduler, InMemoryOperationStore, createRecoveryManager } from '../dist/index.js';
import { PermissionPolicy, ToolRegistry } from '../dist/index.js';

// Mock provider for testing
function createMockProvider() {
  return {
    id: 'test',
    async listModels() { return []; },
    async complete(request) {
      const messages = request.messages || [];
      const lastMessage = messages[messages.length - 1];
      if (lastMessage && lastMessage.role === 'user' && lastMessage.content === 'execute plan') {
        return {
          message: {
            role: 'assistant',
            content: 'I will execute the plan',
            toolCalls: [{ id: 'call_1', name: 'test_tool', arguments: { step: 1 } }],
          },
          finishReason: 'tool_calls',
        };
      }
      if (lastMessage && lastMessage.toolCalls) {
        return {
          message: { role: 'assistant', content: 'Plan completed' },
          finishReason: 'stop',
        };
      }
      return {
        message: { role: 'assistant', content: 'done' },
        finishReason: 'stop',
      };
    },
  };
}

function createTools() {
  const tools = new ToolRegistry();
  tools.register({
    definition: {
      name: 'test_tool',
      description: 'Test tool for plan execution',
      parameters: {
        type: 'object',
        properties: { step: { type: 'number' } },
        additionalProperties: false
      },
    },
    risk: 'routine',
    async execute(args) {
      return { executed: true, step: args.step };
    },
  });
  return tools;
}

function createPolicy() {
  return new PermissionPolicy([
    { toolName: 'test_tool', mode: 'allow', maxAutoApprovedRisk: 'routine' },
  ]);
}

test('AgentRuntime accepts scheduler', async () => {
  const provider = createMockProvider();
  const tools = createTools();
  const policy = createPolicy();

  const scheduler = createTaskScheduler();

  const runtime = new AgentRuntime(provider, tools, policy, undefined, undefined, undefined, scheduler);

  const retrievedScheduler = runtime.getScheduler();
  assert.strictEqual(retrievedScheduler, scheduler);
});

test('AgentRuntime can schedule plan execution', async () => {
  const provider = createMockProvider();
  const tools = createTools();
  const policy = createPolicy();

  const scheduler = createTaskScheduler();

  const runtime = new AgentRuntime(provider, tools, policy, undefined, undefined, undefined, scheduler);

  const plan = {
    name: 'Test Plan',
    description: 'A test plan',
    steps: [
      { tool: 'test_tool', arguments: { step: 1 } },
      { tool: 'test_tool', arguments: { step: 2 } },
    ],
  };

  const recurrence = { type: 'once', at: new Date(Date.now() + 60000).toISOString() };

  const task = await runtime.schedulePlan(plan, recurrence);

  assert.ok(task.id);
  assert.strictEqual(task.name, 'Plan: Test Plan');
  assert.strictEqual(task.tool, 'plan_execution');
});

test('AgentRuntime default scheduler is created', async () => {
  const provider = createMockProvider();
  const tools = createTools();
  const policy = createPolicy();

  const runtime = new AgentRuntime(provider, tools, policy);

  const scheduler = runtime.getScheduler();
  assert.ok(scheduler instanceof TaskScheduler);
});