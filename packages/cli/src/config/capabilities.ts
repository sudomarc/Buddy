import type { ModelCapability } from "@buddy/core";
import type { BuddyConfig } from "./store.js";

/** Capabilities involved in the computer-control setup flow. */
export const SETUP_CAPABILITIES = ["chat", "tool-calling", "vision"] as const;

export interface DeclaredCapabilityAnswers {
  toolCalling: boolean;
  vision: boolean;
}

/**
 * Builds the declared capability list from explicit user answers.
 *
 * Nothing is inferred from the model name: a capability is present only when
 * the caller confirms it. `chat` is always included for a chat model.
 */
export function buildDeclaredCapabilities(answers: DeclaredCapabilityAnswers): ModelCapability[] {
  const capabilities: ModelCapability[] = ["chat"];
  if (answers.toolCalling) capabilities.push("tool-calling");
  if (answers.vision) capabilities.push("vision");
  return capabilities;
}

/** Merges confirmed computer capabilities into the existing declaration for one exact model. */
export function mergeDeclaredCapabilities(
  existing: readonly ModelCapability[],
  answers: DeclaredCapabilityAnswers,
): ModelCapability[] {
  const preserved = existing.filter((capability) => capability !== "tool-calling" && capability !== "vision");
  return [...new Set<ModelCapability>([...preserved, ...buildDeclaredCapabilities(answers)])];
}

/**
 * Stores capabilities for one exact provider/model pair.
 *
 * Other providers, models and capabilities are preserved. Built-in providers
 * need a `baseUrl` when written under `providers`, so the resolved base URL is
 * kept in the entry.
 */
export function applyModelCapabilities(
  config: BuddyConfig,
  providerId: string,
  modelId: string,
  baseUrl: string,
  capabilities: ModelCapability[],
): BuddyConfig {
  if (modelId.trim().length === 0) throw new TypeError("Model id must not be empty.");
  if (capabilities.length === 0) throw new TypeError("At least one capability is required.");
  const existing = config.providers?.[providerId];
  const entry = existing ? { ...existing } : { baseUrl };
  const deduped = [...new Set(capabilities)];
  entry.modelCapabilities = {
    ...(existing?.modelCapabilities ?? {}),
    [modelId]: deduped,
  };
  return {
    ...config,
    providers: {
      ...(config.providers ?? {}),
      [providerId]: entry,
    },
  };
}
