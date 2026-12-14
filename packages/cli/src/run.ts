import {
  AgentRuntime,
  PermissionPolicy,
  ToolRegistry,
  type ChatMessage,
} from "@buddy/core";
import { createProvider } from "./runtime.js";
import { writeOut } from "./output.js";

export interface RunPromptOptions {
  baseUrl: string;
  model: string;
  apiKeyEnv: string;
  system?: string;
  prompt: string;
  maxSteps: number;
  json: boolean;
  signal?: AbortSignal;
}

function createTools(): { tools: ToolRegistry; policy: PermissionPolicy } {
  const tools = new ToolRegistry();
  tools.register({
    definition: {
      name: "get_time",
      description: "Return the current UTC time from this machine.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
    risk: "routine",
    async execute() {
      return { time: new Date().toISOString() };
    },
  });
  const policy = new PermissionPolicy([
    { toolName: "get_time", mode: "allow", maxAutoApprovedRisk: "routine" },
  ]);
  return { tools, policy };
}

export async function runPrompt(options: RunPromptOptions): Promise<number> {
  const provider = createProvider(options.baseUrl, options.apiKeyEnv);
  const { tools, policy } = createTools();
  const messages: ChatMessage[] = [];
  if (options.system !== undefined && options.system.trim().length > 0) {
    messages.push({ role: "system", content: options.system });
  }
  messages.push({ role: "user", content: options.prompt });

  const buddy = new AgentRuntime(provider, tools, policy, options.maxSteps);
  const result = await buddy.run({
    userId: "local-cli",
    model: options.model,
    messages,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

  if (options.json) {
    writeOut(JSON.stringify({
      model: options.model,
      content: result.message.content,
      steps: result.steps,
    }, null, 2));
    return 0;
  }

  writeOut(result.message.content);
  return 0;
}
