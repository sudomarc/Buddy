import {
  AgentRuntime,
  type ChatMessage,
  type MessageContentPart,
  createRecoveryManager,
  FileOperationStore,
  TerminalConfirmationUI,
} from "@buddy/core";
import { resolveTarget } from "./resolve.js";
import { writeOut, writeErr } from "./output.js";
import { createTools } from "./tools.js";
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
}

function getCliDataDir(): string {
  const envDir = process.env.BUDDY_DATA_DIR;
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

  // Create recovery manager with file-based persistence for CLI
  const dataDir = getCliDataDir();
  const operationStore = new FileOperationStore(dataDir);
  const recoveryManager = createRecoveryManager({ autoRecoverOnStartup: true }, operationStore);

  // Start recovery manager to load persisted operations and recover interrupted ones
  await recoveryManager.start();

  // Create terminal confirmation UI for CLI
  const confirmationUI = new TerminalConfirmationUI();

  const buddy = new AgentRuntime(target.adapter, tools, policy, options.maxSteps, recoveryManager, confirmationUI);
  const result = await buddy.run({
    userId: "local-cli",
    model,
    messages,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

  // Stop recovery manager
  await recoveryManager.stop();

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
