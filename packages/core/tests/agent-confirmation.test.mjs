import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentRuntime, PermissionPolicy, ToolRegistry, TerminalConfirmationUI, GUIConfirmationUI } from '../dist/index.js';

// Mock provider for testing
function createMockProvider() {
  return {
    id: 'test',
    async listModels() { return []; },
    async complete(request) {
      // Check if the request has tool calls
      const messages = request.messages || [];
      const lastMessage = messages[messages.length - 1];
      if (lastMessage && lastMessage.role === 'user' && lastMessage.content === 'test with tool') {
        return {
          message: {
            role: 'assistant',
            content: 'I will call the delete tool',
            toolCalls: [{ id: 'call_1', name: 'file_delete', arguments: { path: '/test/file.txt' } }],
          },
          finishReason: 'tool_calls',
        };
      }
      if (lastMessage && lastMessage.role === 'user' && lastMessage.content === 'test with risky tool') {
        return {
          message: {
            role: 'assistant',
            content: 'I will call the shell tool',
            toolCalls: [{ id: 'call_1', name: 'shell_command', arguments: { command: 'rm -rf /' } }],
          },
          finishReason: 'tool_calls',
        };
      }
      if (lastMessage && lastMessage.toolCalls) {
        // Second call after tool result
        return {
          message: { role: 'assistant', content: 'Tool completed' },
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

function createToolsWithRisky() {
  const tools = new ToolRegistry();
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
  tools.register({
    definition: {
      name: 'shell_command',
      description: 'Execute shell command',
      parameters: {
        type: 'object',
        properties: { command: { type: 'string' } },
        additionalProperties: false
      },
    },
    risk: 'financial',
    async execute(args) {
      return { output: 'executed: ' + args.command };
    },
  });
  tools.register({
    definition: {
      name: 'safe_tool',
      description: 'Safe tool',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
    risk: 'routine',
    async execute() {
      return { result: 'safe' };
    },
  });
  return tools;
}

function createPolicy() {
  return new PermissionPolicy([
    { toolName: 'file_delete', mode: 'confirm', maxAutoApprovedRisk: 'medium' },
    { toolName: 'shell_command', mode: 'confirm', maxAutoApprovedRisk: 'medium' },
    { toolName: 'safe_tool', mode: 'allow', maxAutoApprovedRisk: 'routine' },
  ]);
}

test('AgentRuntime requests confirmation for high-risk tools', async () => {
  const provider = createMockProvider();
  const tools = createToolsWithRisky();
  const policy = createPolicy();

  // Create a mock confirmation UI that tracks calls
  let confirmationRequested = false;
  let confirmationContext = null;

  const mockConfirmationUI = {
    async requestConfirmation(context) {
      confirmationRequested = true;
      confirmationContext = context;
      return { confirmed: true, timestamp: new Date().toISOString(), userId: 'test' };
    }
  };

  // Pass the mock confirmation UI to AgentRuntime (not onToolApproval)
  const runtime = new AgentRuntime(provider, tools, policy, undefined, undefined, mockConfirmationUI);

  try {
    await runtime.run({
      userId: 'test-user',
      model: 'test-model',
      messages: [{ role: 'user', content: 'test with tool' }],
      // Do NOT pass onToolApproval - use built-in confirmation UI
    });
  } catch (e) {
    // Expected if confirmation fails
  }

  assert.ok(confirmationRequested, 'Confirmation should be requested for high-risk tool');
  // The confirmation context has actionType and riskLevel, not toolName/risk directly
  assert.strictEqual(confirmationContext?.metadata?.toolName, 'file_delete');
  assert.strictEqual(confirmationContext?.riskLevel, 'high');
});

test('AgentRuntime proceeds without confirmation for routine tools', async () => {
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
            content: 'I will call safe tool',
            toolCalls: [{ id: 'call_1', name: 'safe_tool', arguments: {} }],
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

  const tools = createToolsWithRisky();
  const policy = createPolicy();

  let confirmationRequested = false;

  const mockConfirmationUI = {
    async requestConfirmation(context) {
      confirmationRequested = true;
      return { confirmed: true, timestamp: new Date().toISOString(), userId: 'test' };
    }
  };

  const runtime = new AgentRuntime(provider, tools, policy, undefined, undefined, mockConfirmationUI);

  const result = await runtime.run({
    userId: 'test-user',
    model: 'test-model',
    messages: [{ role: 'user', content: 'test safe tool' }],
    // Do NOT pass onToolApproval - use built-in confirmation UI
  });

  assert.ok(!confirmationRequested, 'Confirmation should not be requested for routine tool');
  assert.ok(result.message.content.includes('Tool completed'));
});

test('AgentRuntime throws ToolApprovalDeniedError when user denies', async () => {
  const provider = createMockProvider();
  const tools = createToolsWithRisky();
  const policy = createPolicy();

  const mockConfirmationUI = {
    async requestConfirmation(context) {
      return { confirmed: false, reason: 'User declined', timestamp: new Date().toISOString(), userId: 'test' };
    }
  };

  const runtime = new AgentRuntime(provider, tools, policy, undefined, undefined, mockConfirmationUI);

  try {
    await runtime.run({
      userId: 'test-user',
      model: 'test-model',
      messages: [{ role: 'user', content: 'test with tool' }],
      // Do NOT pass onToolApproval - use built-in confirmation UI
    });
    assert.fail('Should have thrown ToolApprovalDeniedError');
  } catch (e) {
    assert.strictEqual(e.name, 'ToolApprovalDeniedError');
    assert.ok(e.message.includes('file_delete'));
  }
});

test('TerminalConfirmationUI denies actions listed in autoDenyActions', async () => {
  const ui = new TerminalConfirmationUI({
    requireConfirmationFor: ['medium', 'high', 'critical'],
    autoApproveActions: [],
    autoDenyActions: ['file_delete'],
    maxConfirmationsPerSession: 50,
    confirmationTimeoutMs: 1000,
  });
  const result = await ui.requestConfirmation({
    actionType: 'file_delete',
    description: 'Delete a file',
    riskLevel: 'low',
    resources: [],
    reversible: false,
    impactSeverity: 'low',
  });
  assert.equal(result.confirmed, false);
});

test('GUI confirmation requires a response for an explicit low-risk ask', async () => {
  const sent = [];
  const window = {
    isDestroyed: () => false,
    webContents: { send: (channel, payload) => sent.push({ channel, payload }) },
  };
  const ui = new GUIConfirmationUI(() => window);
  const pending = ui.requestConfirmation({
    actionType: 'custom',
    description: 'routine tool requiring explicit approval',
    riskLevel: 'low',
    confirmationRequired: true,
    resources: [],
    reversible: true,
    impactSeverity: 'low',
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].channel, 'confirmation:request');
  ui.handleResponse(sent[0].payload.requestId, false, 'declined');
  const result = await pending;
  assert.equal(result.confirmed, false);
  assert.equal(result.reason, 'declined');
});
