import { BUILTIN_PROVIDERS, findBuiltinProvider, type ProviderDefinition } from "./catalog.js";
import type { BuddyConfig } from "./store.js";

/**
 * Resolves a provider id to a usable definition.
 *
 * A built-in provider can be pointed at a different endpoint by saving it under
 * `providers` in the configuration file; a provider that is not built in must
 * be defined there.
 */
export function resolveProviderDefinition(
  config: BuddyConfig,
  providerId: string,
): ProviderDefinition | undefined {
  const builtin = findBuiltinProvider(providerId);
  const custom = config.providers?.[providerId];

  if (!builtin && !custom) return undefined;

  if (builtin && !custom) return builtin;
  if (!builtin && custom) {
    return {
      id: providerId,
      label: custom.label ?? providerId,
      baseUrl: custom.baseUrl,
      env: [],
      requiresKey: false,
      local: isLoopback(custom.baseUrl),
      note: "Configured endpoint.",
      protocol: "openai-compatible",
      ...(custom.modelCapabilities ? { modelCapabilities: custom.modelCapabilities } : {}),
    };
  }

  return {
    ...(builtin as ProviderDefinition),
    baseUrl: custom?.baseUrl ?? (builtin as ProviderDefinition).baseUrl,
    ...(custom?.label ? { label: custom.label } : {}),
    ...(custom?.modelCapabilities ? { modelCapabilities: custom.modelCapabilities } : {}),
  };
}

/** Every provider the user can pick: the built-in catalog plus configured ones. */
export function listProviders(config: BuddyConfig): ProviderDefinition[] {
  const providers = BUILTIN_PROVIDERS.map((provider) => {
    const custom = config.providers?.[provider.id];
    if (!custom) return provider;
    return {
      ...provider,
      baseUrl: custom.baseUrl,
      ...(custom.label ? { label: custom.label } : {}),
      ...(custom.modelCapabilities ? { modelCapabilities: custom.modelCapabilities } : {}),
    };
  });

  for (const [id, custom] of Object.entries(config.providers ?? {})) {
    if (findBuiltinProvider(id)) continue;
    providers.push({
      id,
      label: custom.label ?? id,
      baseUrl: custom.baseUrl,
      env: [],
      requiresKey: false,
      local: isLoopback(custom.baseUrl),
      note: "Configured endpoint.",
      protocol: "openai-compatible",
      ...(custom.modelCapabilities ? { modelCapabilities: custom.modelCapabilities } : {}),
    });
  }

  return providers;
}

function isLoopback(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl);
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}
