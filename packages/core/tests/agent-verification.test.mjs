import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgentRuntime,
  PermissionPolicy,
  ToolRegistry,
  UnverifiedPublishError,
  assertVerificationAllowsPublish,
  buildVerificationReport,
  classifyToolOutcome,
  formatVerificationReport,
} from '../dist/index.js';

test('classifies explicit tool signals and never upgrades unknown to success', () => {
  assert.equal(classifyToolOutcome('shell_run', 1, { type: 'shell', exitCode: 0 }).status, 'verified');
  assert.deepEqual(
    classifyToolOutcome('shell_run', 2, { type: 'shell', exitCode: 1 }),
    { tool: 'shell_run', step: 2, status: 'failed', detail: 'exit code 1' },
  );
  assert.equal(classifyToolOutcome('shell_run', 1, { type: 'shell', exitCode: null, timedOut: true }).status, 'failed');
  assert.equal(classifyToolOutcome('web_fetch', 1, { error: 'HTTP 500' }).status, 'failed');
  assert.equal(classifyToolOutcome('fs_write', 1, { ok: false }).status, 'failed');
  assert.equal(classifyToolOutcome('get_time', 1, { time: '2026-01-01T00:00:00.000Z' }).status, 'unknown');
});

test('builds an honest aggregate verdict', () => {
  assert.equal(buildVerificationReport([]).status, 'unverified');
  assert.equal(buildVerificationReport([
    { tool: 'shell_run', step: 1, status: 'verified', detail: 'exit code 0' },
  ]).status, 'verified');
  assert.equal(buildVerificationReport([
    { tool: 'shell_run', step: 1, status: 'verified', detail: 'exit code 0' },
    { tool: 'get_time', step: 2, status: 'unknown', detail: 'no signal' },
  ]).status, 'unverified');
  assert.equal(buildVerificationReport([
    { tool: 'shell_run', step: 1, status: 'verified', detail: 'exit code 0' },
    { tool: 'shell_run', step: 2, status: 'failed', detail: 'exit code 1' },
  ]).status, 'failed');
});

test('formats a report that cites evidence or admits it is not verified', () => {
  const failed = formatVerificationReport(buildVerificationReport([
    { tool: 'shell_run', step: 2, status: 'failed', detail: 'exit code 1' },
  ]));
  assert.match(failed, /FAILED/);
  assert.match(failed, /shell_run: failed \(exit code 1\)/);
  assert.match(formatVerificationReport(buildVerificationReport([])), /not verified/);
});

test('refuses to merge or publish unless verification passed', () => {
  assert.throws(
    () => assertVerificationAllowsPublish(buildVerificationReport([
      { tool: 'shell_run', step: 1, status: 'failed', detail: 'exit code 1' },
    ])),
    UnverifiedPublishError,
  );
  assert.throws(() => assertVerificationAllowsPublish(buildVerificationReport([])), UnverifiedPublishError);
  assert.doesNotThrow(() => assertVerificationAllowsPublish(buildVerificationReport([
    { tool: 'shell_run', step: 1, status: 'verified', detail: 'exit code 0' },
  ])));
});

function runtimeWithTool(execute) {
  const tools = new ToolRegistry();
  tools.register({
    definition: {
      name: 'shell_run',
      description: 'Run a command',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
    risk: 'routine',
    execute,
  });
  let calls = 0;
  const provider = {
    id: 'test',
    async listModels() { return []; },
    async complete() {
      calls += 1;
      if (calls === 1) {
        return {
          message: {
            role: 'assistant',
            content: '',
            toolCalls: [{ id: 'call_1', name: 'shell_run', arguments: {} }],
          },
          finishReason: 'tool_calls',
        };
      }
      // The model claims success no matter what the tool actually did.
      return {
        message: { role: 'assistant', content: 'All done, everything succeeded.' },
        finishReason: 'stop',
      };
    },
  };
  return new AgentRuntime(provider, tools, new PermissionPolicy([
    { toolName: 'shell_run', mode: 'allow', maxAutoApprovedRisk: 'routine' },
  ]));
}

const runOptions = {
  userId: 'test-user',
  model: 'model-a',
  messages: [{ role: 'user', content: 'Run the tests and report.' }],
};

test('a failing command is reported as failed even when the model claims success', async () => {
  const runtime = runtimeWithTool(async () => ({ type: 'shell', exitCode: 1, stdout: '', stderr: '1 test failed' }));
  const result = await runtime.run(runOptions);
  assert.equal(result.message.content, 'All done, everything succeeded.');
  assert.equal(result.verification.status, 'failed');
  assert.deepEqual(result.verification.evidence, [
    { tool: 'shell_run', step: 1, status: 'failed', detail: 'exit code 1' },
  ]);
});

test('a throwing tool becomes a failed report with the cause, not a silent abort', async () => {
  const runtime = runtimeWithTool(async () => { throw new Error('disk is full'); });
  const result = await runtime.run(runOptions);
  assert.equal(result.verification.status, 'failed');
  assert.match(result.verification.evidence[0].detail, /disk is full/);
  const toolMessage = result.messages.find((message) => message.role === 'tool');
  assert.match(toolMessage.content, /shell_run' failed: disk is full/);
});

test('a passing command is verified by its exit code', async () => {
  const runtime = runtimeWithTool(async () => ({ type: 'shell', exitCode: 0, stdout: 'ok', stderr: '' }));
  const result = await runtime.run(runOptions);
  assert.equal(result.verification.status, 'verified');
});

test('model text alone, with no tool evidence, is unverified', async () => {
  const provider = {
    id: 'test',
    async listModels() { return []; },
    async complete() {
      return { message: { role: 'assistant', content: 'Done.' }, finishReason: 'stop' };
    },
  };
  const runtime = new AgentRuntime(provider, new ToolRegistry(), new PermissionPolicy());
  const result = await runtime.run(runOptions);
  assert.equal(result.verification.status, 'unverified');
  assert.deepEqual(result.verification.evidence, []);
});
