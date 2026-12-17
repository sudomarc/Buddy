import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentRuntime, InMemoryOperationStore, createRecoveryManager, RecoveryManager, TerminalConfirmationUI, createTaskScheduler, TaskScheduler, PermissionPolicy, ToolRegistry } from '../packages/core/dist/index.js';

// Mock provider for testing
function createMockProvider() {
  let callCount = 0;
  return {
    id: 'test',
    async listModels() { return []; },
    async complete(request) {
      const messages = request.messages || [];
      callCount++;
      if (callCount === 1) {
        // First call: user asks for workflow
        return {
          message: {
            role: 'assistant',
            content: 'I will execute the workflow',
            toolCalls: [
              { id: 'call_1', name: 'file_write', arguments: { path: '/test/file.txt', content: 'hello' } },
              { id: 'call_2', name: 'file_read', arguments: { path: '/test/file.txt' } },
            ],
          },
          finishReason: 'tool_calls',
        };
      }
      // Second call: after tool results are added, return completion
      if (callCount === 2) {
        return {
          message: { role: 'assistant', content: 'Workflow completed' },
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
      name: 'file_write',
      description: 'Write a file',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, content: { type: 'string' } },
        additionalProperties: false
      },
    },
    risk: 'sensitive',
    async execute(args) {
      return { written: args.path };
    },
  });
  tools.register({
    definition: {
      name: 'file_read',
      description: 'Read a file',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' } },
        additionalProperties: false
      },
    },
    risk: 'routine',
    async execute(args) {
      return { content: 'hello', path: args.path };
    },
  });
  tools.register({
    definition: {
      name: 'file_delete',
      description: 'Delete a file',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' } },
        additionalProperties: false
      },
    },
    risk: 'destructive',
    async execute(args) {
      return { deleted: args.path };
    },
  });
  return tools;
}

function createPolicy() {
  return new PermissionPolicy([
    { toolName: 'file_write', mode: 'ask', maxAutoApprovedRisk: 'routine' },
    { toolName: 'file_read', mode: 'allow', maxAutoApprovedRisk: 'routine' },
    { toolName: 'file_delete', mode: 'ask', maxAutoApprovedRisk: 'routine' },
  ]);
}

test('M3 integration: recovery, confirmation, and scheduling work together', async () => {
  const provider = createMockProvider();
  const tools = createTools();
  const policy = createPolicy();

  // Create recovery manager with persistent store
  const store = new InMemoryOperationStore();
  const recoveryManager = createRecoveryManager({ autoRecoverOnStartup: true }, store);
  await recoveryManager.start();

  // Create confirmation UI
  let confirmationCount = 0;
  const confirmationUI = {
    async requestConfirmation(context) {
      confirmationCount++;
      return { confirmed: true, timestamp: new Date().toISOString(), userId: 'test' };
    }
  };

  // Create AgentRuntime with recovery and confirmation
  const runtime = new AgentRuntime(provider, tools, policy, undefined, recoveryManager, confirmationUI);

  // Execute a workflow with multiple tool calls
  const result = await runtime.run({
    userId: 'test-user',
    model: 'test-model',
    messages: [{ role: 'user', content: 'test workflow' }],
  });

  // Verify the workflow completed
  assert.ok(result.message.content.includes('Workflow completed'));

  // Verify operations were tracked in recovery manager
  const operations = await store.query({});
  assert.ok(operations.length >= 2, `Expected at least 2 operations, got ${operations.length}`);

  // Verify both operations completed
  for (const op of operations) {
    assert.strictEqual(op.status, 'completed');
    assert.ok(op.completedAt);
    assert.ok(op.result);
  }

  // Verify confirmations were requested for sensitive tools
  assert.ok(confirmationCount >= 1, 'Confirmation should be requested for sensitive tools');

  // Verify recovery manager is accessible
  const retrievedRecovery = runtime.getRecoveryManager();
  assert.ok(retrievedRecovery instanceof RecoveryManager);

  // Clean up
  await recoveryManager.stop();
});

test('M3 integration: recovery handles interruption', async () => {
  const provider = createMockProvider();
  const tools = createTools();
  const policy = createPolicy();

  const store = new InMemoryOperationStore();
  const recoveryManager = createRecoveryManager({ autoRecoverOnStartup: false }, store);

  const runtime = new AgentRuntime(provider, tools, policy, undefined, recoveryManager);

  const controller = new AbortController();

  // Start run and abort it
  const runPromise = runtime.run({
    userId: 'test-user',
    model: 'test-model',
    messages: [{ role: 'user', content: 'test workflow' }],
    signal: controller.signal,
  });

  controller.abort();

  try {
    await runPromise;
  } catch (e) {
    // Expected
  }

  // Verify operations were marked as interrupted
  const operations = await store.query({});
  for (const op of operations) {
    assert.ok(op.status === 'interrupted' || op.status === 'failed',
      `Operation ${op.id} should be interrupted or failed, got ${op.status}`);
  }
});

test('M3 integration: audit trail events are emitted', async () => {
  const provider = createMockProvider();
  const tools = createTools();
  const policy = createPolicy();

  const store = new InMemoryOperationStore();
  const recoveryManager = createRecoveryManager({ autoRecoverOnStartup: false }, store);

  // Create confirmation UI that approves all requests
  const confirmationUI = {
    async requestConfirmation() {
      return { confirmed: true, timestamp: new Date().toISOString(), userId: 'test' };
    }
  };

  const events = [];
  recoveryManager.on('started', (e) => events.push(e));
  recoveryManager.on('completed', (e) => events.push(e));
  recoveryManager.on('failed', (e) => events.push(e));
  recoveryManager.on('interrupted', (e) => events.push(e));

  const runtime = new AgentRuntime(provider, tools, policy, undefined, recoveryManager, confirmationUI);

  await runtime.run({
    userId: 'test-user',
    model: 'test-model',
    messages: [{ role: 'user', content: 'test workflow' }],
  });

  // Verify events were emitted
  const startedEvents = events.filter(e => e.type === 'started');
  const completedEvents = events.filter(e => e.type === 'completed');

  assert.ok(startedEvents.length >= 2, 'Should have started events for each tool');
  assert.ok(completedEvents.length >= 2, 'Should have completed events for each tool');
});