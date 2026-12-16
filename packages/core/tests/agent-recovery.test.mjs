import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentRuntime, InMemoryOperationStore, createRecoveryManager, RecoveryManager } from '../dist/index.js';
import { FileOperationStore } from '../dist/index.js';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PermissionPolicy, ToolRegistry } from '../dist/index.js';

// Mock provider for testing
function createMockProvider() {
  return {
    id: 'test',
    async listModels() { return []; },
    async complete() {
      return { message: { role: 'assistant', content: 'done' }, finishReason: 'stop' };
    },
  };
}

function createTools() {
  const tools = new ToolRegistry();
  tools.register({
    definition: {
      name: 'test_tool',
      description: 'Test tool',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
    risk: 'routine',
    async execute() {
      return { result: 'success' };
    },
  });
  return tools;
}

function createPolicy() {
  return new PermissionPolicy([
    { toolName: 'test_tool', mode: 'allow', maxAutoApprovedRisk: 'routine' },
    { toolName: 'failing_tool', mode: 'allow', maxAutoApprovedRisk: 'routine' },
  ]);
}

test('AgentRuntime creates recovery manager by default', async () => {
  const provider = createMockProvider();
  const tools = createTools();
  const policy = createPolicy();

  const runtime = new AgentRuntime(provider, tools, policy);

  // Should have a recovery manager accessible
  const recoveryManager = runtime.getRecoveryManager();
  assert.ok(recoveryManager, 'Recovery manager should exist');
  assert.ok(recoveryManager instanceof RecoveryManager);
});

test('AgentRuntime accepts custom recovery manager', async () => {
  const provider = createMockProvider();
  const tools = createTools();
  const policy = createPolicy();

  const customStore = new InMemoryOperationStore();
  const customRecoveryManager = createRecoveryManager({}, customStore);

  const runtime = new AgentRuntime(provider, tools, policy, undefined, customRecoveryManager);

  const recoveryManager = runtime.getRecoveryManager();
  assert.strictEqual(recoveryManager, customRecoveryManager);
});

test('AgentRuntime creates operation for tool execution', async () => {
  // Create a provider that returns a tool call
  let callCount = 0;
  const provider = {
    id: 'test',
    async listModels() { return []; },
    async complete(request) {
      callCount++;
      if (callCount === 1) {
        return {
          message: {
            role: 'assistant',
            content: 'Calling tool',
            toolCalls: [{ id: 'call_1', name: 'test_tool', arguments: {} }],
          },
          finishReason: 'tool_calls',
        };
      }
      return {
        message: { role: 'assistant', content: 'Tool completed' },
        finishReason: 'stop',
      };
    },
  };

  const tools = createTools();
  const policy = createPolicy();

  const store = new InMemoryOperationStore();
  const recoveryManager = createRecoveryManager({}, store);

  const runtime = new AgentRuntime(provider, tools, policy, undefined, recoveryManager);

  await runtime.run({
    userId: 'test-user',
    model: 'test-model',
    messages: [{ role: 'user', content: 'test' }],
  });

  // Check that an operation was created for the tool execution
  const operations = await store.query({ type: 'tool_execution' });
  assert.ok(operations.length > 0, 'Should have created at least one operation');

  const operation = operations[0];
  assert.strictEqual(operation.type, 'tool_execution');
  assert.strictEqual(operation.status, 'completed');
  assert.ok(operation.toolName === 'test_tool');
});

test('AgentRuntime updates operation on tool completion', async () => {
  let callCount = 0;
  const provider = {
    id: 'test',
    async listModels() { return []; },
    async complete(request) {
      callCount++;
      if (callCount === 1) {
        return {
          message: {
            role: 'assistant',
            content: 'Calling tool',
            toolCalls: [{ id: 'call_1', name: 'test_tool', arguments: {} }],
          },
          finishReason: 'tool_calls',
        };
      }
      return {
        message: { role: 'assistant', content: 'Tool completed' },
        finishReason: 'stop',
      };
    },
  };

  const tools = createTools();
  const policy = createPolicy();

  const store = new InMemoryOperationStore();
  const recoveryManager = createRecoveryManager({}, store);

  const runtime = new AgentRuntime(provider, tools, policy, undefined, recoveryManager);

  await runtime.run({
    userId: 'test-user',
    model: 'test-model',
    messages: [{ role: 'user', content: 'test' }],
  });

  const operations = await store.query({ type: 'tool_execution' });
  const operation = operations[0];

  assert.strictEqual(operation.status, 'completed');
  assert.ok(operation.result !== undefined);
  assert.ok(operation.completedAt !== undefined);
});

test('AgentRuntime updates operation on tool failure', async () => {
  // Create a provider that returns a tool call that will fail
  let callCount = 0;
  const provider = {
    id: 'test',
    async listModels() { return []; },
    async complete(request) {
      callCount++;
      if (callCount === 1) {
        return {
          message: {
            role: 'assistant',
            content: 'Calling tool',
            toolCalls: [{ id: 'call_1', name: 'failing_tool', arguments: {} }],
          },
          finishReason: 'tool_calls',
        };
      }
      return {
        message: { role: 'assistant', content: 'Tool failed' },
        finishReason: 'stop',
      };
    },
  };

  const tools = new ToolRegistry();
  tools.register({
    definition: {
      name: 'failing_tool',
      description: 'Tool that fails',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
    risk: 'routine',
    async execute() {
      throw new Error('Tool execution failed');
    },
  });

  const policy = createPolicy();
  const store = new InMemoryOperationStore();
  const recoveryManager = createRecoveryManager({}, store);

  const runtime = new AgentRuntime(provider, tools, policy, undefined, recoveryManager);

  try {
    await runtime.run({
      userId: 'test-user',
      model: 'test-model',
      messages: [{ role: 'user', content: 'test' }],
    });
  } catch (e) {
    // Expected to fail
  }

  const operations = await store.query({ type: 'tool_execution' });
  const operation = operations[0];

  assert.strictEqual(operation.status, 'failed');
  assert.ok(operation.error !== undefined);
  assert.ok(operation.completedAt !== undefined);
});

test('AgentRuntime handles interrupted operations', async () => {
  const provider = createMockProvider();
  const tools = createTools();
  const policy = createPolicy();

  const store = new InMemoryOperationStore();
  const recoveryManager = createRecoveryManager({}, store);

  const runtime = new AgentRuntime(provider, tools, policy, undefined, recoveryManager);

  const controller = new AbortController();

  // Start run and abort it
  const runPromise = runtime.run({
    userId: 'test-user',
    model: 'test-model',
    messages: [{ role: 'user', content: 'test' }],
    signal: controller.signal,
  });

  // Abort immediately
  controller.abort();

  try {
    await runPromise;
  } catch (e) {
    // Expected
  }

  const operations = await store.query({ type: 'tool_execution' });
  // Operations should be marked as interrupted
  for (const op of operations) {
    assert.ok(op.status === 'interrupted' || op.status === 'failed',
      `Operation ${op.id} should be interrupted or failed, got ${op.status}`);
  }
});

test('RecoveryManager refuses to retry operations explicitly marked non-retryable', async () => {
  const store = new InMemoryOperationStore();
  const recoveryManager = createRecoveryManager({ autoRecoverOnStartup: false }, store);
  const operationId = await recoveryManager.startOperation('tool_execution', 'Type into desktop', {
    toolName: 'computer_type_text',
    arguments: { text: '[redacted]' },
    retryable: false,
  });
  await recoveryManager.updateOperation(operationId, { status: 'interrupted' });

  const result = await recoveryManager.retryOperation(operationId);
  assert.equal(result.success, false);
  assert.match(result.error, /not marked as retryable/i);
});

function persistedOperation(id) {
  const now = new Date().toISOString();
  return { id, type: 'tool_execution', description: 'Concurrent persistence regression test',
    status: 'pending', startedAt: now, updatedAt: now, retryCount: 0, maxRetries: 3, retryable: true };
}

test('FileOperationStore serializes concurrent saves across independent instances', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'buddy-operation-store-'));
  const path = join(dir, 'operations.json');
  try {
    const stores = Array.from({ length: 8 }, () => new FileOperationStore(path));
    await Promise.all(stores.map((store, index) => store.save(persistedOperation('operation-' + index))));
    const stored = await new FileOperationStore(path).query();
    assert.deepEqual(stored.map((operation) => operation.id).sort(),
      Array.from({ length: 8 }, (_, index) => 'operation-' + index).sort());
    assert.equal(JSON.parse(await readFile(path, 'utf8')).length, 8);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('FileOperationStore concurrent reads return a complete snapshot', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'buddy-operation-read-'));
  const path = join(dir, 'operations.json');
  try {
    await writeFile(path, JSON.stringify([persistedOperation('seed-operation')]), 'utf8');
    const store = new FileOperationStore(path);
    const [loaded, queried] = await Promise.all([store.load('seed-operation'), store.query({ status: 'pending' })]);
    assert.equal(loaded?.id, 'seed-operation');
    assert.equal(queried.length, 1);
    assert.equal(queried[0].id, 'seed-operation');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
