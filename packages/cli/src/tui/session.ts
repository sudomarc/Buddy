import {
  AgentRuntime,
  OpenAICompatibleProvider,
  type AgentRunEvent,
  type ChatMessage,
  type ToolApprovalRequest,
} from "@buddy/core";
import type { ProviderDefinition } from "../config/catalog.js";
import { createTools } from "../tools.js";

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
  const { tools, policy } = createTools({ enableFilesystem: true });
  const runtime = new AgentRuntime(provider, tools, policy, 8);
  return runtime.run({
    userId: "local-tui",
    model: input.model,
    messages: input.messages,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
    ...(input.onEvent === undefined ? {} : { onEvent: input.onEvent }),
    ...(input.onToolApproval === undefined ? {} : { onToolApproval: input.onToolApproval }),
  });
}
