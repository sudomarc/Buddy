import {
  AgentRuntime,
  formatVerificationReport,
  type ChatMessage,
  type MessageContentPart,
  createRecoveryManager,
  createFileOperationStore,
} from "@buddy/core";
import { resolveTarget } from "./resolve.js";
import { writeOut, writeErr } from "./output.js";
import { createTools } from "./tools.js";
import { captureFromPrompt, memoryContextFor } from "./memory.js";
import { homedir } from "node:os";
import { join } from "node:path";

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
  onContent?: (content: string) => void;
}

function getCliDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const envDir = env.BUDDY_DATA_DIR;
  if (envDir) return envDir;
  return join(homedir(), ".buddy", "cli");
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

  const env = options.env ?? process.env;
  const captured = await captureFromPrompt(options.prompt, env).catch(() => undefined);
  if (captured) writeErr(`Remembered: ${captured.content}`);
  const memoryContext = await memoryContextFor(options.prompt, env);
  const { tools, policy } = createTools();
  const messages: ChatMessage[] = [];
  if (options.system !== undefined) {
    if (typeof options.system === "string") {
      messages.push({ role: "system", content: options.system });
    } else {
      messages.push({ role: "system", content: options.system });
    }
  }
  if (memoryContext) messages.push({ role: "system", content: memoryContext });
  messages.push({ role: "user", content: options.prompt });

  // Create recovery manager with file-based persistence for CLI
  const dataDir = getCliDataDir(options.env ?? process.env);
  const operationStore = createFileOperationStore(dataDir);
  const recoveryManager = createRecoveryManager({ autoRecoverOnStartup: true }, operationStore);

  // Always stop the cleanup timer, including when provider requests or tool calls fail.
  const result = await (async () => {
    try {
      await recoveryManager.start();
      const buddy = new AgentRuntime(target.adapter, tools, policy, options.maxSteps, recoveryManager);
      return await buddy.run({
        userId: "local-cli",
        model,
        messages,
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      });
    } finally {
      await recoveryManager.stop();
    }
  })();

  if (options.json) {
    writeOut(JSON.stringify({
      provider: target.provider.id,
      model,
      content: result.message.content,
      steps: result.steps,
      verification: result.verification,
    }, null, 2));
    return result.verification.status === "failed" ? 1 : 0;
  }

  if (options.onContent) options.onContent(typeof result.message.content === "string" ? result.message.content : JSON.stringify(result.message.content));
  const resultContent = typeof result.message.content === "string" ? result.message.content : JSON.stringify(result.message.content);
  writeOut(resultContent);
  // The model's own words are never the verdict: always append the
  // evidence-based verification report, and fail the process when a tool
  // outcome failed so scripts and CI cannot read this run as a success.
  writeOut(formatVerificationReport(result.verification));
  return result.verification.status === "failed" ? 1 : 0;
}
