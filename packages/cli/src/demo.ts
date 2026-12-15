import {
  AgentRuntime,
  PermissionPolicy,
  ToolRegistry,
  type ChatProvider,
  type ModelInfo,
  type ProviderRequest,
  type ProviderResponse,
} from "@buddy/core";
import { writeOut } from "./output.js";

function createDemoProvider(): ChatProvider {
  return {
    id: "buddy-demo",
    async listModels(): Promise<ModelInfo[]> {
      return [{ id: "buddy-demo-model", capabilities: ["chat", "tool-calling"], pricing: "free" }];
    },
    async complete(request: ProviderRequest): Promise<ProviderResponse> {
      const toolResult = [...request.messages].reverse().find((message) => message.role === "tool");
      if (!toolResult) {
        return {
          message: {
            role: "assistant",
            content: "",
            toolCalls: [{ id: "demo-call-1", name: "get_time", arguments: {} }],
          },
          finishReason: "tool_calls",
        };
      }
      const toolContent = typeof toolResult.content === "string" ? toolResult.content : JSON.stringify(toolResult.content);
      return {
        message: {
          role: "assistant",
          content: `The local get_time tool returned ${toolContent}. This was a deterministic, offline agent loop.`,
        },
        finishReason: "stop",
      };
    },
  };
}

export async function runDemo(): Promise<number> {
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
  const buddy = new AgentRuntime(createDemoProvider(), tools, policy, 4);
  const result = await buddy.run({
    userId: "local-demo",
    model: "buddy-demo-model",
    messages: [{ role: "user", content: "What time is it?" }],
  });

  writeOut("BUDDY demo (deterministic; no network, no API key)");
  writeOut("");
  writeOut(`> What time is it?`);
  const resultContent = typeof result.message.content === "string" ? result.message.content : JSON.stringify(result.message.content);
  writeOut(resultContent);
  writeOut("");
  writeOut(`Completed in ${result.steps} agent step(s).`);
  return 0;
}
