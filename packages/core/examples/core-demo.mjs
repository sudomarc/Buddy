import {
  AgentRuntime,
  PermissionPolicy,
  ToolRegistry,
} from '../dist/index.js';

// This provider is deliberately deterministic: it demonstrates the agent/tool loop
// without requiring an API key or claiming that a real model call has occurred.
let completion = 0;
const demoProvider = {
  id: 'deterministic-demo',
  async listModels() { return [{ id: 'demo-model', capabilities: ['chat'], pricing: 'unknown' }]; },
  async complete() {
    completion += 1;
    if (completion === 1) {
      return {
        message: {
          role: 'assistant',
          content: '',
          toolCalls: [{ id: 'call-time-1', name: 'get_time', arguments: {} }],
        },
        finishReason: 'tool_calls',
      };
    }
    return {
      message: { role: 'assistant', content: 'The local demo tool returned 18:00 UTC.' },
      finishReason: 'stop',
    };
  },
};

const tools = new ToolRegistry();
tools.register({
  definition: {
    name: 'get_time',
    description: 'Return a fixed UTC time for this local demonstration.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  risk: 'routine',
  async execute() { return { time: '18:00 UTC' }; },
});

const policy = new PermissionPolicy([
  { toolName: 'get_time', mode: 'allow', maxAutoApprovedRisk: 'routine' },
]);
const buddy = new AgentRuntime(demoProvider, tools, policy);
const result = await buddy.run({
  userId: 'demo-user',
  model: 'demo-model',
  messages: [{ role: 'user', content: 'What time is it?' }],
});

process.stdout.write(`${result.message.content}\nCompleted in ${result.steps} agent steps.\n`);
