import type { ProviderDefinition } from "../config/catalog.js";

export type ComputerCapability = "vision" | "tool-calling";

export interface ComputerModelSupport {
  ok: boolean;
  missing: ComputerCapability[];
  declared: string[];
  unsupported: ComputerCapability[];
  limitation?: string;
}

const REQUIRED: readonly ComputerCapability[] = ["vision", "tool-calling"];

interface KnownModelLimitation {
  unsupported: readonly ComputerCapability[];
  message: string;
  recommendation?: string;
}

/**
 * Verified model limitations that user declarations cannot override.
 * NVIDIA describes Nemotron 3.5 Lightning as text-only; use Super VL for images.
 */
const KNOWN_MODEL_LIMITATIONS: Readonly<Record<string, KnownModelLimitation>> = Object.freeze({
  "nvidia/nemotron-3.5-lightning-30b-a3b": {
    unsupported: ["vision"],
    message: "NVIDIA décrit Nemotron 3.5 Lightning comme un modèle text-only : il ne peut pas analyser les captures d'écran.",
    recommendation: "nvidia/nemotron-3.5-super-vl-120b-a12b",
  },
});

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
    return { ok: false, missing: [...REQUIRED], declared: [], unsupported: [] };
  }
  const declared = provider.modelCapabilities?.[modelId] ?? [];
  const knownLimitation = KNOWN_MODEL_LIMITATIONS[modelId.toLowerCase()];
  const unsupported = [...(knownLimitation?.unsupported ?? [])];
  const usableDeclarations = declared.filter(
    (capability) => !unsupported.includes(capability as ComputerCapability),
  );
  const missing = REQUIRED.filter((capability) => !usableDeclarations.includes(capability));
  return {
    ok: missing.length === 0,
    missing,
    declared: [...declared],
    unsupported,
    ...(knownLimitation ? { limitation: knownLimitation.message } : {}),
  };
}

export function formatComputerModelSupportIssue(
  providerId: string,
  modelId: string,
  missing: ComputerCapability[],
): string {
  const limitation = KNOWN_MODEL_LIMITATIONS[modelId.toLowerCase()];
  const base = "Le contrôle de l'ordinateur est prêt, mais ce modèle (" + providerId + "/" + modelId + ") "
    + "n'est pas encore configuré pour cela (capacités manquantes : " + missing.join(", ") + "). "
    + "BUDDY ne contrôlera pas l'ordinateur sans cette configuration. ";
  if (limitation) {
    return base + limitation.message
      + (limitation.recommendation ? " Modèle conseillé pour le contrôle visuel : " + limitation.recommendation + "." : "");
  }
  return base + "Lance /setup pour déclarer les capacités réelles de ce modèle (modelCapabilities).";
}
