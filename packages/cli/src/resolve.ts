import { UsageError } from "./args.js";
import { resolveProviderDefinition } from "./config/active.js";
import type { ProviderDefinition, ProviderProtocol } from "./config/catalog.js";
import { resolveCredential, type ResolvedCredential } from "./config/credentials.js";
import { readConfig } from "./config/store.js";
import { emptyAuthStore, loadVaultAuth, openCredentialVault } from "./config/vault.js";
import { DEFAULT_API_KEY_ENV } from "./runtime.js";
import { OpenAICompatibleProvider } from "@buddy/core";
import { AnthropicProvider } from "@buddy/core";
import { GoogleProvider } from "@buddy/core";

export interface TargetRequest {
  /** Overrides the endpoint of the selected provider. */
  baseUrl?: string;
  /** Overrides the configured model. */
  model?: string;
  /** Overrides the configured provider. */
  providerId?: string;
  /** An explicitly requested environment variable wins over a saved account. */
  explicitEnvName?: string;
  /** Fail when no model can be determined. */
  requireModel?: boolean;
  env: NodeJS.ProcessEnv;
}

export interface ResolvedTarget {
  provider: ProviderDefinition;
  credential: ResolvedCredential;
  /** The model to use, when one was requested or configured. */
  model?: string;
  /** The instantiated provider adapter. */
  adapter: OpenAICompatibleProvider | AnthropicProvider | GoogleProvider;
}

/**
 * Resolves the provider, credential and model a command should use.
 *
 * The configured provider is used by default; `--base-url` on its own falls
 * back to a generic OpenAI-compatible endpoint that reads `BUDDY_API_KEY`.
 */
export async function resolveTarget(request: TargetRequest): Promise<ResolvedTarget> {
  const config = await readConfig(request.env);
  let auth = emptyAuthStore();
  let vaultUnavailable = false;
  try {
    const vault = await openCredentialVault(request.env);
    try {
      const loaded = await loadVaultAuth(vault, request.env);
      auth = loaded.auth;
    } finally {
      await vault.close();
    }
  } catch {
    // Never consult legacy plaintext auth.json. Environment keys remain usable.
    vaultUnavailable = true;
  }

  const providerId = request.providerId ?? config.provider;
  let provider: ProviderDefinition;

  if (providerId) {
    const resolved = resolveProviderDefinition(config, providerId);
    if (!resolved) {
      if (providerId === "custom") {
        throw new UsageError(
          "The 'custom' provider was retired. NVIDIA is now an official provider: "
          + "run 'buddy auth login nvidia' (or set NVIDIA_API_KEY), then use --provider nvidia.",
        );
      }
      const known = [...(config.providers ? Object.keys(config.providers).filter((id) => id !== "custom") : []), "openai", "nvidia"].join(", ");
      throw new UsageError(`Unknown provider '${providerId}'. Known providers: ${known}.`);
    }
    provider = request.baseUrl ? { ...resolved, baseUrl: request.baseUrl } : resolved;
  } else if (request.baseUrl) {
    provider = {
      id: "openai-compatible",
      label: "OpenAI-compatible endpoint",
      baseUrl: request.baseUrl,
      env: [DEFAULT_API_KEY_ENV],
      requiresKey: false,
      local: false,
      note: "",
      protocol: "openai-compatible",
    };
  } else {
    const notice = config.migrationNotices?.join(" ");
    throw new UsageError(
      (notice ? `${notice} ` : "")
      + "No provider is configured. Run 'buddy auth login' to store one, or pass --base-url.",
    );
  }

  const credential = resolveCredential(provider, auth, request.env, {
    ...(request.explicitEnvName ? { explicitEnvName: request.explicitEnvName } : {}),
  });

  if (provider.requiresKey && credential.source === "none") {
    if (vaultUnavailable) {
      throw new UsageError("The OS credential keyring is unavailable and no provider environment key was found. Unlock a supported keyring or configure the provider environment variable; legacy auth.json is not read.");
    }
    throw new UsageError("No credential is available for this provider. Run buddy auth login or configure its environment variable.");
  }

  // Create the appropriate provider adapter based on protocol
  const protocol = (provider as ProviderDefinition & { protocol?: ProviderProtocol }).protocol ?? "openai-compatible";
  let adapter: OpenAICompatibleProvider | AnthropicProvider | GoogleProvider;

  switch (protocol) {
    case "anthropic":
      adapter = new AnthropicProvider({
        baseUrl: provider.baseUrl,
        providerId: provider.id,
        ...(credential.key === undefined ? {} : { apiKey: credential.key }),
      });
      break;
    case "google":
      adapter = new GoogleProvider({
        baseUrl: provider.baseUrl,
        providerId: provider.id,
        ...(credential.key === undefined ? {} : { apiKey: credential.key }),
      });
      break;
    case "openai-compatible":
    default:
      adapter = new OpenAICompatibleProvider({
        baseUrl: provider.baseUrl,
        providerId: provider.id,
        ...(credential.key === undefined ? {} : { apiKey: credential.key }),
      });
      break;
  }

  const model = request.model ?? config.model ?? provider.defaultModel;
  if (request.requireModel && !model) {
    throw new UsageError("No model is selected. Run 'buddy models' to choose one, or pass --model.");
  }

  return {
    provider,
    credential,
    adapter,
    ...(model ? { model } : {}),
  };
}
