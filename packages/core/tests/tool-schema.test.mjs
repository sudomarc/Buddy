import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgentRuntime,
  PermissionPolicy,
  ToolArgumentValidationError,
  ToolRegistry,
  ToolSchemaError,
} from '../dist/index.js';

function registerMessageTool(registry, onExecute) {
  registry.register({
    definition: {
      name: 'send_message',
      description: 'Send a message to a configured destination.',
      parameters: {
        type: 'object',
        properties: {
          destination: { type: 'string', enum: ['email', 'file'] },
          body: { type: 'string', minLength: 1, maxLength: 100 },
          options: {
            type: 'object',
            properties: { retries: { type: 'integer', minimum: 0, maximum: 3 } },
            required: ['retries'],
            additionalProperties: false,
          },
        },
        required: ['destination', 'body', 'options'],
        additionalProperties: false,
      },
    },
    risk: 'routine',
    execute: onExecute,
  });
}

test('tool registration rejects invalid JSON schemas', () => {
  const registry = new ToolRegistry();
  assert.throws(() => registry.register({
    definition: {
      name: 'invalid_tool',
      description: 'Has an invalid schema.',
      parameters: { type: 'object', properties: { count: { type: 'not-a-json-schema-type' } } },
    },
    risk: 'routine',
    execute: async () => 'never',
  }), (error) => {
    assert.ok(error instanceof ToolSchemaError);
    assert.match(error.message, /invalid JSON Schema/);
    return true;
  });
});

test('tool arguments are schema-validated before a handler can run', async () => {
  let executions = 0;
  const registry = new ToolRegistry();
  registerMessageTool(registry, async (arguments_) => {
    executions += 1;
    return arguments_;
  });

  await assert.rejects(
    registry.get('send_message').execute({
      destination: 'email',
      body: 'top-secret-payload',
      options: { retries: 9 },
    }, { userId: 'alice' }),
    (error) => {
      assert.ok(error instanceof ToolArgumentValidationError);
      assert.equal(error.issues.length, 1);
      assert.equal(error.issues[0].path, '/options/retries');
      assert.equal(error.message.includes('top-secret-payload'), false);
      return true;
    },
  );
  await assert.rejects(
    registry.get('send_message').execute({
      destination: 'email',
      body: 'hello',
      options: { retries: 1 },
      injected: true,
    }, { userId: 'alice' }),
    (error) => {
      assert.ok(error instanceof ToolArgumentValidationError);
      assert.equal(error.issues[0].keyword, 'additionalProperties');
      return true;
    },
  );
  assert.equal(executions, 0);
});

test('valid tool arguments pass unchanged to the handler', async () => {
  const registry = new ToolRegistry();
  registerMessageTool(registry, async (arguments_) => ({ sent: true, arguments_ }));
  const result = await registry.get('send_message').execute({
    destination: 'file',
    body: 'hello',
    options: { retries: 2 },
  }, { userId: 'alice' });
  assert.deepEqual(result, {
    sent: true,
    arguments_: { destination: 'file', body: 'hello', options: { retries: 2 } },
  });
});

test('standard formats and required properties are supported', async () => {
  const registry = new ToolRegistry();
  registry.register({
    definition: {
      name: 'contact_email',
      description: 'Validate a contact email address.',
      parameters: {
        type: 'object',
        properties: { email: { type: 'string', format: 'email' } },
        required: ['identifier', 'email'],
      },
    },
    risk: 'routine',
    execute: async (arguments_) => arguments_,
  });

  const result = await registry.get('contact_email').execute({
    identifier: 'contact-1',
    email: 'buddy@example.com',
  }, { userId: 'alice' });
  assert.equal(result.email, 'buddy@example.com');
  await assert.rejects(
    registry.get('contact_email').execute({
      identifier: 'contact-1',
      email: 'not-an-email',
    }, { userId: 'alice' }),
    (error) => {
      assert.ok(error instanceof ToolArgumentValidationError);
      assert.equal(error.issues[0].keyword, 'format');
      return true;
    },
  );
});

test('schema snapshots and registry facades cannot be weakened by mutation', async () => {
  let executions = 0;
  const registry = new ToolRegistry();
  const definition = {
    name: 'bounded_tool',
    description: 'Accepts a bounded integer.',
    parameters: {
      type: 'object',
      properties: { count: { type: 'integer', maximum: 3 } },
      required: ['count'],
      additionalProperties: false,
    },
  };
  registry.register({
    definition,
    risk: 'routine',
    execute: async () => { executions += 1; },
  });
  definition.parameters.properties.count.maximum = 100;

  const tool = registry.get('bounded_tool');
  assert.throws(() => { tool.execute = async () => 'bypass'; }, TypeError);
  assert.throws(() => { tool.risk = 'destructive'; }, TypeError);
  tool.definition.parameters.properties.count.maximum = 100;
  registry.definitions()[0].parameters.properties.count.maximum = 100;

  assert.equal(registry.get('bounded_tool').definition.parameters.properties.count.maximum, 3);
  assert.equal(registry.definitions()[0].parameters.properties.count.maximum, 3);
  await assert.rejects(
    registry.get('bounded_tool').execute({ count: 99 }, { userId: 'alice' }),
    ToolArgumentValidationError,
  );
  assert.equal(executions, 0);
});

test('agent rejects invalid model-generated arguments before tool dispatch', async () => {
  let executions = 0;
  const registry = new ToolRegistry();
  registerMessageTool(registry, async () => { executions += 1; });
  const provider = {
    id: 'fake',
    listModels: async () => [],
    complete: async () => ({
      message: {
        role: 'assistant',
        content: '',
        toolCalls: [{
          id: 'call-1',
          name: 'send_message',
          arguments: { destination: 'email', body: 'hello', options: { retries: 99 } },
        }],
      },
      finishReason: 'tool_calls',
    }),
  };
  const runtime = new AgentRuntime(provider, registry, new PermissionPolicy([
    { toolName: 'send_message', mode: 'allow', maxAutoApprovedRisk: 'routine' },
  ]));

  await assert.rejects(
    runtime.run({ userId: 'alice', model: 'test', messages: [{ role: 'user', content: 'send it' }] }),
    ToolArgumentValidationError,
  );
  assert.equal(executions, 0);
});
