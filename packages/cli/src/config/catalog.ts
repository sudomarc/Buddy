import type { ModelCapability } from "@buddy/core";

/**
 * Built-in provider catalog.
 *
 * Includes both OpenAI-compatible endpoints and native adapters for Anthropic
 * and Google. The protocol field indicates which adapter to use.
 */
export type ProviderProtocol = "openai-compatible" | "anthropic" | "google";

export interface ProviderDefinition {
  id: string;
  label: string;
  /** Base URL for the API, without a trailing slash. */
  baseUrl: string;
  /** Environment variables that may supply the API key, in priority order. */
  env: string[];
  /** Whether the provider is usable without any credential. */
  requiresKey: boolean;
  /** Local endpoints run on the user's own machine. */
  local: boolean;
  /** One-line description shown in the provider picker. */
  note: string;
  /** Protocol adapter to use for this provider. */
  protocol: ProviderProtocol;
  /** Explicit per-model capability overrides; nothing is inferred from model names. */
  modelCapabilities?: Record<string, ModelCapability[]>;
  /** Model selected by default when this provider is chosen and none is set. */
  defaultModel?: string;
}

export const BUILTIN_PROVIDERS: readonly ProviderDefinition[] = [
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    env: ["OPENAI_API_KEY"],
    requiresKey: true,
    local: false,
    note: "api.openai.com/v1",
    protocol: "openai-compatible",
  },
  {
    id: "anthropic",
    label: "Anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    env: ["ANTHROPIC_API_KEY"],
    requiresKey: true,
    local: false,
    note: "Claude models (native adapter)",
    protocol: "anthropic",
  },
  {
    id: "google",
    label: "Google",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    env: ["GOOGLE_API_KEY", "GEMINI_API_KEY"],
    requiresKey: true,
    local: false,
    note: "Gemini models (native adapter)",
    protocol: "google",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    env: ["OPENROUTER_API_KEY"],
    requiresKey: true,
    local: false,
    note: "One key, many models.",
    protocol: "openai-compatible",
  },
  {
    id: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    env: ["GROQ_API_KEY"],
    requiresKey: true,
    local: false,
    note: "Fast OpenAI-compatible inference.",
    protocol: "openai-compatible",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    env: ["DEEPSEEK_API_KEY"],
    requiresKey: true,
    local: false,
    note: "OpenAI-compatible DeepSeek models.",
    protocol: "openai-compatible",
  },
  {
    id: "mistral",
    label: "Mistral",
    baseUrl: "https://api.mistral.ai/v1",
    env: ["MISTRAL_API_KEY"],
    requiresKey: true,
    local: false,
    note: "OpenAI-compatible Mistral models.",
    protocol: "openai-compatible",
  },
  {
    id: "together",
    label: "Together AI",
    baseUrl: "https://api.together.xyz/v1",
    env: ["TOGETHER_API_KEY"],
    requiresKey: true,
    local: false,
    note: "Hosted open models.",
    protocol: "openai-compatible",
  },
  {
    id: "xai",
    label: "xAI",
    baseUrl: "https://api.x.ai/v1",
    env: ["XAI_API_KEY"],
    requiresKey: true,
    local: false,
    note: "OpenAI-compatible Grok models.",
    protocol: "openai-compatible",
  },
  {
    id: "nvidia",
    label: "NVIDIA",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    env: ["NVIDIA_API_KEY"],
    requiresKey: true,
    local: false,
    note: "integrate.api.nvidia.com/v1 · thinking off by default",
    protocol: "openai-compatible",
    // Bench 2026-12-23 with thinking off: chat 0.9s, tool calling 1.0s,
    // by far the fastest correct model tried. Its screenshot vision path
    // is refused by NVIDIA safety screening (HTTP 503), so the runtime
    // never sends it raw screenshots; see KNOWN_SCREENING_BROKEN_MODELS.
    defaultModel: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    modelCapabilities: {
      "nvidia/nemotron-3.5-super-vl-120b-a12b": ["chat", "tool-calling", "vision"],
    },
  },
  {
    id: "ollama",
    label: "Ollama (local)",
    baseUrl: "http://127.0.0.1:11434/v1",
    env: ["OLLAMA_API_KEY"],
    requiresKey: false,
    local: true,
    note: "Local models; no key needed.",
    protocol: "openai-compatible",
  },
  {
    id: "lmstudio",
    label: "LM Studio (local)",
    baseUrl: "http://127.0.0.1:1234/v1",
    env: ["LMSTUDIO_API_KEY"],
    requiresKey: false,
    local: true,
    note: "Local models; no key needed.",
    protocol: "openai-compatible",
  },
  {
    id: "vllm",
    label: "vLLM (local)",
    baseUrl: "http://127.0.0.1:8000/v1",
    env: ["VLLM_API_KEY"],
    requiresKey: false,
    local: true,
    note: "Local OpenAI-compatible server.",
    protocol: "openai-compatible",
  },
];

export function findBuiltinProvider(id: string): ProviderDefinition | undefined {
  return BUILTIN_PROVIDERS.find((provider) => provider.id === id);
}
