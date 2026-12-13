import { Ajv, type ErrorObject, type ValidateFunction } from "ajv";
import * as formatsModule from "ajv-formats";

export interface ToolArgumentIssue {
  path: string;
  keyword: string;
  message: string;
}

export class ToolSchemaError extends TypeError {
  constructor(
    readonly toolName: string,
    options?: ErrorOptions,
  ) {
    super(`Tool '${toolName}' has an invalid JSON Schema.`, options);
    this.name = "ToolSchemaError";
  }
}

export class ToolArgumentValidationError extends TypeError {
  constructor(
    readonly toolName: string,
    readonly issues: ToolArgumentIssue[],
  ) {
    const summary = issues.length > 0
      ? issues.map((issue) => `${issue.path || "/"} ${issue.message}`).join("; ")
      : "arguments are invalid";
    super(`Tool '${toolName}' arguments failed schema validation: ${summary}`);
    this.name = "ToolArgumentValidationError";
  }
}

/**
 * Compile and apply a tool's declared JSON Schema. Schemas are treated as
 * untrusted input: invalid schemas are rejected when the tool is registered,
 * and invalid arguments are rejected before the tool handler can run.
 */
export interface CompiledToolSchema {
  parameters: Record<string, unknown>;
  validate: ValidateFunction;
}

export class ToolSchemaValidator {
  private readonly ajv: Ajv;

  constructor() {
    this.ajv = new Ajv({
      // Fail fast to keep validation work and error output bounded for
      // untrusted model arguments.
      allErrors: false,
      strict: true,
      // Draft-07 permits required properties that are not repeated under
      // `properties`; keep strict checking for the remaining schema rules.
      strictRequired: false,
      validateFormats: true,
    });
    const addFormats = formatsModule.default as unknown as (instance: Ajv) => Ajv;
    addFormats(this.ajv);
  }

  compile(toolName: string, schema: Record<string, unknown>): CompiledToolSchema {
    try {
      // Snapshot the schema so neither a caller nor a later definition mutation
      // can change what is advertised to the model or accepted at execution.
      const parameters = structuredClone(schema);
      return { parameters, validate: this.ajv.compile(parameters) };
    } catch (cause) {
      throw new ToolSchemaError(toolName, { cause });
    }
  }

  validate(
    toolName: string,
    schema: CompiledToolSchema,
    arguments_: Record<string, unknown>,
  ): void {
    if (schema.validate(arguments_)) return;
    throw new ToolArgumentValidationError(toolName, (schema.validate.errors ?? []).map(toIssue));
  }
}

function toIssue(error: ErrorObject): ToolArgumentIssue {
  return {
    path: error.instancePath,
    keyword: error.keyword,
    message: error.message ?? "is invalid",
  };
}
