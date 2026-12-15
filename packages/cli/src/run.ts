import {
  AgentRuntime,
  OpenAICompatibleProvider,
  type ChatMessage,
} from "@buddy/core";
import { resolveTarget } from "./resolve.js";
import { writeOut } from "./output.js";
import { createTools } from "./tools.js";

export interface RunPromptOptions {
  baseUrl?: string;
  model?: string;
  provider?: string;
  apiKeyEnv?: string;
  system?: string;
  prompt: string;
  maxSteps: number;
  json: boolean;
  signal?: AbortSignal;
  env?: NodeJS.ProcessEnv;
}

export async function runPrompt(options: RunPromptOptions): Promise<number> {
  const target = await resolveTarget({
    ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }),
    ...(options.model === undefined ? {} : { model: options.model }),
    ...(options.provider === undefined ? {} : { providerId: options.provider }),
    ...(options.apiKeyEnv === undefined ? {} : { explicitEnvName: options.apiKeyEnv }),
    requireModel: true,
    env: options.env ?? process.env,
  });
  const model = target.model;
  if (model === undefined) {
    throw new Error("No model was resolved for this run.");
  }

  const { tools, policy } = createTools();
  const messages: ChatMessage[] = [];
  if (options.system !== undefined && options.system.trim().length > 0) {
    messages.push({ role: "system", content: options.system });
  }
  messages.push({ role: "user", content: options.prompt });

  const provider = new OpenAICompatibleProvider({
    baseUrl: target.provider.baseUrl,
    providerId: target.provider.id,
    ...(target.credential.key === undefined ? {} : { apiKey: target.credential.key }),
  });

  const buddy = new AgentRuntime(provider, tools, policy, options.maxSteps);
  const result = await buddy.run({
    userId: "local-cli",
    model,
    messages,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

  if (options.json) {
    writeOut(JSON.stringify({
      provider: target.provider.id,
      model,
      content: result.message.content,
      steps: result.steps,
    }, null, 2));
    return 0;
  }

  writeOut(result.message.content);
  return 0;
}
