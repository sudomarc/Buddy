import {
  AgentRuntime,
  type ChatMessage,
  type MessageContentPart,
} from "@buddy/core";
import { resolveTarget } from "./resolve.js";
import { writeOut } from "./output.js";
import { createTools } from "./tools.js";

export interface RunPromptOptions {
  baseUrl?: string;
  model?: string;
  provider?: string;
  apiKeyEnv?: string;
  system?: string | MessageContentPart[];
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
  if (options.system !== undefined) {
    if (typeof options.system === "string") {
      messages.push({ role: "system", content: options.system });
    } else {
      messages.push({ role: "system", content: options.system });
    }
  }
  messages.push({ role: "user", content: options.prompt });

  const buddy = new AgentRuntime(target.adapter, tools, policy, options.maxSteps);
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

  const resultContent = typeof result.message.content === "string" ? result.message.content : JSON.stringify(result.message.content);
  writeOut(resultContent);
  return 0;
}
