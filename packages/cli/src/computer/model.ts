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
  return "Le contrôle de l'ordinateur est prêt, mais ce modèle (" + providerId + "/" + modelId + ") "
    + "n'est pas encore configuré pour cela (capacités manquantes : " + missing.join(", ") + "). "
    + "BUDDY ne contrôlera pas l'ordinateur sans cette configuration. "
    + "Lance /setup pour déclarer ce que ce modèle sait faire (modelCapabilities), "
    + "et uniquement si tu fais confiance à ce modèle et à ce fournisseur.";
}
