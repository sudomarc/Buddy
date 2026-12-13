import type { ToolDefinition } from "../providers/types.js";
import type { ToolRisk } from "../security/policy.js";
import { ToolSchemaValidator } from "./schema.js";

export interface ToolContext {
  userId: string;
  signal?: AbortSignal;
}

export interface BuddyTool {
  readonly definition: ToolDefinition;
  readonly risk: ToolRisk;
  readonly execute: (arguments_: Record<string, unknown>, context: ToolContext) => Promise<unknown>;
}

export class ToolRegistry {
  private readonly tools = new Map<string, BuddyTool>();
  private readonly schemaValidator = new ToolSchemaValidator();

  register(tool: BuddyTool): void {
    const name = tool.definition.name;
    if (!/^[a-z][a-z0-9_]{1,63}$/.test(name)) {
      throw new TypeError("Tool names must use 2–64 lowercase letters, numbers or underscores and start with a letter.");
    }
    if (this.tools.has(name)) throw new Error(`Tool '${name}' is already registered.`);

    // Compile once so later mutation of the definition cannot weaken the
    // executable boundary. The compiled validator runs before every handler.
    const schema = this.schemaValidator.compile(name, tool.definition.parameters);
    const handler = tool.execute.bind(tool);
    this.tools.set(name, {
      definition: {
        ...tool.definition,
        parameters: schema.parameters,
      },
      risk: tool.risk,
      execute: async (arguments_, context) => {
        this.schemaValidator.validate(name, schema, arguments_);
        return handler(arguments_, context);
      },
    });
  }

  get(name: string): BuddyTool | undefined {
    const tool = this.tools.get(name);
    if (!tool) return undefined;
    return Object.freeze({
      definition: cloneToolDefinition(tool.definition),
      risk: tool.risk,
      execute: tool.execute,
    });
  }

  definitions(): ToolDefinition[] {
    return [...this.tools.values()].map((tool) => cloneToolDefinition(tool.definition));
  }
}

function cloneToolDefinition(definition: ToolDefinition): ToolDefinition {
  return {
    ...definition,
    parameters: structuredClone(definition.parameters),
  };
}
