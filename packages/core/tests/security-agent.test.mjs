import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgentRuntime,
  PermissionPolicy,
  ToolApprovalRequiredError,
  ToolRegistry,
} from '../dist/index.js';

test('permission policy defaults to deny and gates elevated risk', () => {
  const policy = new PermissionPolicy();
  assert.equal(policy.evaluate('read_file', 'routine').allowed, false);
  policy.set({ toolName: 'read_file', mode: 'allow' });
  assert.equal(policy.evaluate('read_file', 'routine').allowed, true);
  assert.equal(policy.evaluate('read_file', 'destructive').requiresConfirmation, true);
  policy.set({ toolName: 'delete_file', mode: 'allow', maxAutoApprovedRisk: 'destructive' });
  assert.equal(policy.evaluate('delete_file', 'destructive').requiresConfirmation, true);
  policy.set({
    toolName: 'computer_type_text',
    mode: 'allow',
    maxAutoApprovedRisk: 'destructive',
    allowDestructive: true,
  });
  assert.equal(policy.evaluate('computer_type_text', 'destructive').allowed, true);
  assert.equal(policy.evaluate('computer_type_text', 'destructive').requiresConfirmation, false);
  policy.set({ toolName: 'pay_invoice', mode: 'allow', maxAutoApprovedRisk: 'financial' });
  assert.equal(policy.evaluate('pay_invoice', 'financial').requiresConfirmation, true);
  policy.set({ toolName: 'send_email', mode: 'ask' });
  assert.equal(policy.evaluate('send_email', 'sensitive').requiresConfirmation, true);
});

test('agent executes only registered and explicitly permitted tools', async () => {
  let executions = 0;
  const tools = new ToolRegistry();
  tools.register({
    definition: { name: 'get_time', description: 'Return UTC time', parameters: { type: 'object' } },
    risk: 'routine',
    execute: async (_args, context) => { executions += 1; return { userId: context.userId, time: '12:00' }; },
  });
  const provider = {
    id: 'fake',
    listModels: async () => [],
    complete: async ({ messages }) => {
      if (messages.at(-1).role === 'tool') {
        return { message: { role: 'assistant', content: 'It is 12:00 UTC.' }, finishReason: 'stop' };
      }
      return {
        message: {
          role: 'assistant', content: '',
          toolCalls: [{ id: 'call-1', name: 'get_time', arguments: {} }],
        },
        finishReason: 'tool_calls',
      };
    },
  };
  const denied = new AgentRuntime(provider, tools, new PermissionPolicy());
  await assert.rejects(denied.run({ userId: 'alice', model: 'test', messages: [{ role: 'user', content: 'time?' }] }), /not permitted/);
  assert.equal(executions, 0);

  const allowed = new AgentRuntime(provider, tools, new PermissionPolicy([
    { toolName: 'get_time', mode: 'allow', maxAutoApprovedRisk: 'routine' },
  ]));
  const result = await allowed.run({ userId: 'alice', model: 'test', messages: [{ role: 'user', content: 'time?' }] });
  assert.equal(result.message.content, 'It is 12:00 UTC.');
  assert.equal(executions, 1);
});

test('agent stops instead of auto-executing tools that require confirmation', async () => {
  const tools = new ToolRegistry();
  tools.register({
    definition: { name: 'delete_file', description: 'Delete a file', parameters: { type: 'object' } },
    risk: 'destructive',
    execute: async () => 'deleted',
  });
  const provider = {
    id: 'fake', listModels: async () => [],
    complete: async () => ({
      message: { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'delete_file', arguments: { path: '/x' } }] },
      finishReason: 'tool_calls',
    }),
  };
  const runtime = new AgentRuntime(provider, tools, new PermissionPolicy([
    { toolName: 'delete_file', mode: 'allow', maxAutoApprovedRisk: 'routine' },
  ]));
  await assert.rejects(
    runtime.run({ userId: 'alice', model: 'test', messages: [{ role: 'user', content: 'delete it' }] }),
    (error) => error instanceof ToolApprovalRequiredError,
  );
});
