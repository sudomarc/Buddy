import type { ProviderDefinition } from "../config/catalog.js";

export type ComputerCapability = "vision" | "tool-calling";

export interface ComputerModelSupport {
  ok: boolean;
  missing: ComputerCapability[];
  declared: string[];
}

const REQUIRED: readonly ComputerCapability[] = ["vision", "tool-calling"];

/**
 * Returns whether a model is explicitly declared as capable for computer control.
 *
 * No capability is inferred from model names. Missing declarations are treated as unsupported.
 */
export function getComputerModelSupport(
  provider: ProviderDefinition | undefined,
  modelId: string | undefined,
): ComputerModelSupport {
  if (!provider || !modelId) {
    return { ok: false, missing: [...REQUIRED], declared: [] };
  }
  const declared = provider.modelCapabilities?.[modelId] ?? [];
  const missing = REQUIRED.filter((capability) => !declared.includes(capability));
  return { ok: missing.length === 0, missing, declared: [...declared] };
}

export function formatComputerModelSupportIssue(
  providerId: string,
  modelId: string,
  missing: ComputerCapability[],
): string {
  const caps = JSON.stringify(["chat", "tool-calling", "vision"]);
  return "Computer control is ready, but the active model (" + providerId + "/" + modelId + ") "
    + "does not declare the required capabilities: " + missing.join(", ") + ". "
    + "BUDDY will not control the computer without explicit model capabilities. "
    + "To enable it, add modelCapabilities for this exact model in config (providers."
    + providerId + ".modelCapabilities[\"" + modelId + "\"] = " + caps + ") and only if you trust that model/provider supports vision and tool calling.";
}
