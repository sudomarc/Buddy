import {
  AgentRuntime,
  OpenAICompatibleProvider,
  type AgentRunEvent,
  type ChatMessage,
  type ToolApprovalRequest,
  type ComputerController,
  type ModelCapability,
} from "@buddy/core";
import type { ProviderDefinition } from "../config/catalog.js";
import { createTools } from "../tools.js";
import type { ComputerMode } from "../computer/mode.js";
import type { ComputerActionLog } from "../computer/guard.js";
import type { Autonomy } from "../autonomy.js";

export interface AgentTurnInput {
  provider: ProviderDefinition;
  /** Credential for the provider. Omitted for endpoints that need none. */
  apiKey?: string;
  model: string;
  messages: ChatMessage[];
  signal?: AbortSignal;
  onEvent?: (event: AgentRunEvent) => void;
  onToolApproval?: (request: ToolApprovalRequest) => Promise<boolean>;
  /** Enable filesystem tools only from the interactive TUI. */
  enableFilesystem?: boolean;
  computerController?: ComputerController;
  /** Permission mode for computer tools. Defaults to "demande" when omitted. */
  computerMode?: ComputerMode;
  /** Local JSONL journal for approved capability actions. */
  actionJournal?: ComputerActionLog;
  autonomy?: Autonomy;
}

export interface AgentTurnResult {
  message: ChatMessage;
  messages: ChatMessage[];
  steps: number;
}

/**
 * Runs one agent turn against the configured provider.
 *
 * The provider is rebuilt for every turn so a credential saved during the
 * session takes effect immediately.
 */
export async function runAgentTurn(input: AgentTurnInput): Promise<AgentTurnResult> {
  const provider = new OpenAICompatibleProvider({
    baseUrl: input.provider.baseUrl,
    providerId: input.provider.id,
    ...(input.apiKey === undefined ? {} : { apiKey: input.apiKey }),
  });
  const modelCapabilities = input.provider.modelCapabilities?.[input.model] ?? [];
  const computerEnabled = input.computerController !== undefined
    && modelCapabilities.includes("vision")
    && modelCapabilities.includes("tool-calling");
  const { tools, policy } = createTools({
    enableFilesystem: input.enableFilesystem === true,
    ...(input.actionJournal === undefined ? {} : { journal: input.actionJournal }),
    ...(computerEnabled ? { computerController: input.computerController, computerMode: input.computerMode } : {}),
  });
  if (input.autonomy === "autonome") {
    for (const toolName of ["fs_read", "fs_list", "fs_stat", "fs_search", "fs_write", "fs_delete", "shell_run", "web_fetch"]) {
      policy.set({ toolName, mode: "allow", allowDestructive: true, maxAutoApprovedRisk: "destructive" });
    }
  }
  const runtime = new AgentRuntime(provider, tools, policy, 8);
  return runtime.run({
    userId: "local-tui",
    model: input.model,
    messages: input.messages,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
    ...(input.onEvent === undefined ? {} : { onEvent: input.onEvent }),
    ...(input.onToolApproval === undefined ? {} : { onToolApproval: input.onToolApproval }),
    modelCapabilities: modelCapabilities as ModelCapability[],
  });
}
