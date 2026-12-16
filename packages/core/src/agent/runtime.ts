import type { ChatMessage, ChatProvider, ProviderRequest } from "../providers/types.js";
import { PermissionPolicy, type ToolRisk } from "../security/policy.js";
import { ToolRegistry } from "../tools/types.js";
import type { ToolContext } from "../tools/types.js";

/** Progress events emitted while an agent run is in flight. */
export type AgentRunEvent =
  | { type: "step-start"; step: number }
  | { type: "text-delta"; text: string }
  | { type: "tool-call"; name: string; arguments: Record<string, unknown> }
  | { type: "tool-result"; name: string; content: string }
  | { type: "final"; message: ChatMessage; steps: number; usage?: { inputTokens?: number; outputTokens?: number } };

export interface ToolApprovalRequest {
  toolName: string;
  arguments: Record<string, unknown>;
  risk: ToolRisk;
  reason: string;
}

export interface AgentRunOptions {
  userId: string;
  model: string;
  messages: ChatMessage[];
  maxSteps?: number;
  signal?: AbortSignal;
  /** Optional progress sink used by interactive front ends. */
  onEvent?: (event: AgentRunEvent) => void;
  /** Approves one exact tool call. Approval is never persisted or reused. */
  onToolApproval?: (request: ToolApprovalRequest) => Promise<boolean>;
}

export interface AgentRunResult {
  message: ChatMessage;
  messages: ChatMessage[];
  steps: number;
}

export class ToolApprovalRequiredError extends Error {
  constructor(readonly toolName: string, readonly reason: string) {
    super(`Tool '${toolName}' requires confirmation: ${reason}`);
    this.name = "ToolApprovalRequiredError";
  }
}

export class ToolApprovalDeniedError extends Error {
  constructor(readonly toolName: string) {
    super("User denied tool '" + toolName + "'.");
    this.name = "ToolApprovalDeniedError";
  }
}

export class AgentRuntime {
  constructor(
    private readonly provider: ChatProvider,
    private readonly tools: ToolRegistry,
    private readonly policy: PermissionPolicy,
    private readonly maxSteps = 8,
  ) {
    if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 32) {
      throw new RangeError("maxSteps must be an integer between 1 and 32.");
    }
  }

  async run(options: AgentRunOptions): Promise<AgentRunResult> {
    const limit = options.maxSteps ?? this.maxSteps;
    if (!Number.isInteger(limit) || limit < 1 || limit > 32) {
      throw new RangeError("maxSteps must be an integer between 1 and 32.");
    }
    const messages = options.messages.map((message) => ({ ...message }));
    const context: ToolContext = {
      userId: options.userId,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    };

    for (let step = 1; step <= limit; step += 1) {
      if (options.signal?.aborted) throw options.signal.reason ?? new Error("Agent run aborted.");
      const emit = options.onEvent;
      emit?.({ type: "step-start", step });

      const request: ProviderRequest = {
        model: options.model,
        messages,
        tools: this.tools.definitions(),
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      };

      // Streaming is only used when the caller asked for events and the
      // provider actually implements it; capability support is never assumed.
      const response = this.provider.stream && emit
        ? await this.provider.stream(request, {
            onTextDelta: (text) => emit({ type: "text-delta", text }),
          })
        : await this.provider.complete(request);

      messages.push(response.message);
      const calls = response.message.toolCalls ?? [];
      if (calls.length === 0) {
        emit?.({
          type: "final",
          message: response.message,
          steps: step,
          ...(response.usage ? { usage: response.usage } : {}),
        });
        return { message: response.message, messages, steps: step };
      }

      for (const call of calls) {
        const tool = this.tools.get(call.name);
        if (!tool) throw new Error(`Model requested an unknown tool '${call.name}'.`);
        const decision = this.policy.evaluate(call.name, tool.risk);
        const argumentsForExecution = structuredClone(call.arguments);
        if (decision.requiresConfirmation) {
          if (!options.onToolApproval) throw new ToolApprovalRequiredError(call.name, decision.reason);
          const approved = await options.onToolApproval({
            toolName: call.name,
            arguments: structuredClone(argumentsForExecution),
            risk: tool.risk,
            reason: decision.reason,
          });
          if (!approved) throw new ToolApprovalDeniedError(call.name);
          if (options.signal?.aborted) throw options.signal.reason ?? new Error("Agent run aborted.");
        } else if (!decision.allowed) {
          throw new Error(`Tool '${call.name}' is not permitted: ${decision.reason}`);
        }
        emit?.({ type: "tool-call", name: call.name, arguments: argumentsForExecution });
        const result = await tool.execute(argumentsForExecution, context);
        const content = safeToolResult(result);
        messages.push({
          role: "tool",
          toolCallId: call.id,
          content,
        });
        emit?.({ type: "tool-result", name: call.name, content });
      }
    }

    throw new Error(`Agent reached the maximum of ${limit} model/tool steps without completing the task.`);
  }
}

function safeToolResult(value: unknown): string {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) return "null";
    return serialized.length > 20_000 ? `${serialized.slice(0, 20_000)}…[truncated]` : serialized;
  } catch {
    return "[Tool returned a non-serializable result.]";
  }
}
