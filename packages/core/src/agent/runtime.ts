import type { ChatMessage, ChatProvider } from "../providers/types.js";
import { PermissionPolicy } from "../security/policy.js";
import { ToolRegistry } from "../tools/types.js";
import type { ToolContext } from "../tools/types.js";

export interface AgentRunOptions {
  userId: string;
  model: string;
  messages: ChatMessage[];
  maxSteps?: number;
  signal?: AbortSignal;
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
      const response = await this.provider.complete({
        model: options.model,
        messages,
        tools: this.tools.definitions(),
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      });
      messages.push(response.message);
      const calls = response.message.toolCalls ?? [];
      if (calls.length === 0) return { message: response.message, messages, steps: step };

      for (const call of calls) {
        const tool = this.tools.get(call.name);
        if (!tool) throw new Error(`Model requested an unknown tool '${call.name}'.`);
        const decision = this.policy.evaluate(call.name, tool.risk);
        if (decision.requiresConfirmation) throw new ToolApprovalRequiredError(call.name, decision.reason);
        if (!decision.allowed) throw new Error(`Tool '${call.name}' is not permitted: ${decision.reason}`);
        const result = await tool.execute(call.arguments, context);
        messages.push({
          role: "tool",
          toolCallId: call.id,
          content: safeToolResult(result),
        });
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
