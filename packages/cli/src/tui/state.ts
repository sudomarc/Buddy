import type { ChatMessage } from "@buddy/core";
import { resolveProviderDefinition } from "../config/active.js";
import type { ProviderDefinition } from "../config/catalog.js";
import { resolveCredential, type ResolvedCredential } from "../config/credentials.js";
import type { AuthStore, BuddyConfig } from "../config/store.js";
import { createEditorState, type EditorState } from "./editor.js";

/** Everything the terminal interface keeps in memory while it runs. */
export interface TuiState {
  config: BuddyConfig;
  auth: AuthStore;
  /** Provider the user selected in this session. */
  providerId?: string;
  /** Model the user selected in this session. */
  model?: string;
  /** Conversation history sent to the provider. */
  messages: ChatMessage[];
  editor: EditorState;
}

export function createTuiState(config: BuddyConfig, auth: AuthStore): TuiState {
  const provider = config.provider ? resolveProviderDefinition(config, config.provider) : undefined;
  const model = config.model ?? provider?.defaultModel;
  return {
    config,
    auth,
    ...(config.provider ? { providerId: config.provider } : {}),
    ...(model ? { model } : {}),
    messages: [],
    editor: createEditorState(),
  };
}

/** The provider this session talks to, if one is configured and resolvable. */
export function activeProvider(state: TuiState): ProviderDefinition | undefined {
  if (!state.providerId) return undefined;
  return resolveProviderDefinition(state.config, state.providerId);
}

/** The credential that would be used for the active provider. */
export function activeCredential(state: TuiState, env: NodeJS.ProcessEnv): ResolvedCredential | undefined {
  const provider = activeProvider(state);
  if (!provider) return undefined;
  return resolveCredential(provider, state.auth, env);
}
