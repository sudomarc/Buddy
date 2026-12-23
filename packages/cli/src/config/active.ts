import { BUILTIN_PROVIDERS, findBuiltinProvider, type ProviderDefinition } from "./catalog.js";
import type { BuddyConfig, CustomProvider } from "./store.js";

/**
 * Resolves a provider id to a usable definition.
 *
 * A built-in provider can be pointed at a different endpoint by saving it under
 * `providers` in the configuration file; a provider that is not built in must
 * be defined there (for example the managed local-AI provider). The retired
 * `custom` id never resolves: see migrateLegacyCustomProvider in store.ts.
 */
export function resolveProviderDefinition(
  config: BuddyConfig,
  providerId: string,
): ProviderDefinition | undefined {
  if (providerId === "custom") return undefined;
  const builtin = findBuiltinProvider(providerId);
  const configured = config.providers?.[providerId];

  if (!builtin && !configured) return undefined;
  if (builtin && !configured) return builtin;
  if (!builtin && configured) {
    return {
      id: providerId,
      label: configured.label ?? providerId,
      baseUrl: configured.baseUrl,
      env: [],
      requiresKey: false,
      local: isLoopback(configured.baseUrl),
      note: "Configured endpoint.",
      protocol: "openai-compatible",
      ...(configured.modelCapabilities ? { modelCapabilities: configured.modelCapabilities } : {}),
    };
  }

  return mergeConfigured(builtin as ProviderDefinition, configured as CustomProvider);
}

/** Every provider the user can pick: the built-in catalog plus configured ones. */
export function listProviders(config: BuddyConfig): ProviderDefinition[] {
  const providers = BUILTIN_PROVIDERS.map((provider) => {
    const configured = config.providers?.[provider.id];
    return configured ? mergeConfigured(provider, configured) : provider;
  });

  for (const [id, configured] of Object.entries(config.providers ?? {})) {
    if (id === "custom" || findBuiltinProvider(id)) continue;
    providers.push({
      id,
      label: configured.label ?? id,
      baseUrl: configured.baseUrl,
      env: [],
      requiresKey: false,
      local: isLoopback(configured.baseUrl),
      note: "Configured endpoint.",
      protocol: "openai-compatible",
      ...(configured.modelCapabilities ? { modelCapabilities: configured.modelCapabilities } : {}),
    });
  }

  return providers;
}

function mergeConfigured(provider: ProviderDefinition, configured: CustomProvider): ProviderDefinition {
  const modelCapabilities = (provider.modelCapabilities || configured.modelCapabilities)
    ? { ...(provider.modelCapabilities ?? {}), ...(configured.modelCapabilities ?? {}) }
    : undefined;
  return {
    ...provider,
    baseUrl: configured.baseUrl,
    ...(configured.label ? { label: configured.label } : {}),
    ...(modelCapabilities ? { modelCapabilities } : {}),
  };
}

function isLoopback(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl);
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}
