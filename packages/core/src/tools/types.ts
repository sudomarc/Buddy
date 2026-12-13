import type { ToolDefinition } from "../providers/types.js";
import type { ToolRisk } from "../security/policy.js";

export interface ToolContext {
  userId: string;
  signal?: AbortSignal;
}

export interface BuddyTool {
  definition: ToolDefinition;
  risk: ToolRisk;
  execute(arguments_: Record<string, unknown>, context: ToolContext): Promise<unknown>;
}

export class ToolRegistry {
  private readonly tools = new Map<string, BuddyTool>();

  register(tool: BuddyTool): void {
    const name = tool.definition.name;
    if (!/^[a-z][a-z0-9_]{1,63}$/.test(name)) {
      throw new TypeError("Tool names must use 2–64 lowercase letters, numbers or underscores and start with a letter.");
    }
    if (this.tools.has(name)) throw new Error(`Tool '${name}' is already registered.`);
    this.tools.set(name, tool);
  }

  get(name: string): BuddyTool | undefined {
    return this.tools.get(name);
  }

  definitions(): ToolDefinition[] {
    return [...this.tools.values()].map((tool) => tool.definition);
  }
}
