import { PermissionPolicy, ToolRegistry } from "@buddy/core";

/**
 * The tool set exposed to the packaged CLI.
 *
 * Only the read-only `get_time` tool is registered, and the policy allows it
 * explicitly. Every other tool stays unavailable and default-deny.
 */
export function createTools(): { tools: ToolRegistry; policy: PermissionPolicy } {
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
