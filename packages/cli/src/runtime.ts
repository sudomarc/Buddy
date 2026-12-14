import { OpenAICompatibleProvider } from "@buddy/core";
import { UsageError } from "./args.js";

export const DEFAULT_API_KEY_ENV = "BUDDY_API_KEY";

export function validateEnvName(name: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new UsageError(`'${name}' is not a valid environment variable name.`);
  }
  return name;
}

/**
 * Reads a provider key from the configured environment variable. The value is
 * returned to the provider only; callers must never print it.
 */
export function readApiKey(envName: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  validateEnvName(envName);
  const value = env[envName];
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

export function createProvider(baseUrl: string, apiKeyEnv: string): OpenAICompatibleProvider {
  const apiKey = readApiKey(apiKeyEnv);
  return new OpenAICompatibleProvider(
    apiKey === undefined ? { baseUrl } : { baseUrl, apiKey },
  );
}

export function keyStatus(envName: string, env: NodeJS.ProcessEnv = process.env): "set" | "unset" {
  return readApiKey(envName, env) === undefined ? "unset" : "set";
}
