/**
 * Built-in provider catalog.
 *
 * Every entry speaks the OpenAI-compatible chat-completions protocol, which is
 * the only protocol `@buddy/core` implements today. Native Anthropic and Google
 * endpoints are deliberately absent: listing them would promise an adapter that
 * does not exist. `custom` covers any other OpenAI-compatible endpoint.
 */
export interface ProviderDefinition {
  id: string;
  label: string;
  /** Base URL for the OpenAI-compatible API, without a trailing slash. */
  baseUrl: string;
  /** Environment variables that may supply the API key, in priority order. */
  env: string[];
  /** Whether the provider is usable without any credential. */
  requiresKey: boolean;
  /** Local endpoints run on the user's own machine. */
  local: boolean;
  /** One-line description shown in the provider picker. */
  note: string;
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
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    env: ["OPENROUTER_API_KEY"],
    requiresKey: true,
    local: false,
    note: "One key, many models.",
  },
  {
    id: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    env: ["GROQ_API_KEY"],
    requiresKey: true,
    local: false,
    note: "Fast OpenAI-compatible inference.",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    env: ["DEEPSEEK_API_KEY"],
    requiresKey: true,
    local: false,
    note: "OpenAI-compatible DeepSeek models.",
  },
  {
    id: "mistral",
    label: "Mistral",
    baseUrl: "https://api.mistral.ai/v1",
    env: ["MISTRAL_API_KEY"],
    requiresKey: true,
    local: false,
    note: "OpenAI-compatible Mistral models.",
  },
  {
    id: "together",
    label: "Together AI",
    baseUrl: "https://api.together.xyz/v1",
    env: ["TOGETHER_API_KEY"],
    requiresKey: true,
    local: false,
    note: "Hosted open models.",
  },
  {
    id: "xai",
    label: "xAI",
    baseUrl: "https://api.x.ai/v1",
    env: ["XAI_API_KEY"],
    requiresKey: true,
    local: false,
    note: "OpenAI-compatible Grok models.",
  },
  {
    id: "ollama",
    label: "Ollama (local)",
    baseUrl: "http://127.0.0.1:11434/v1",
    env: ["OLLAMA_API_KEY"],
    requiresKey: false,
    local: true,
    note: "Local models; no key needed.",
  },
  {
    id: "lmstudio",
    label: "LM Studio (local)",
    baseUrl: "http://127.0.0.1:1234/v1",
    env: ["LMSTUDIO_API_KEY"],
    requiresKey: false,
    local: true,
    note: "Local models; no key needed.",
  },
  {
    id: "vllm",
    label: "vLLM (local)",
    baseUrl: "http://127.0.0.1:8000/v1",
    env: ["VLLM_API_KEY"],
    requiresKey: false,
    local: true,
    note: "Local OpenAI-compatible server.",
  },
  {
    id: "custom",
    label: "Custom endpoint",
    baseUrl: "",
    env: [],
    requiresKey: false,
    local: false,
    note: "Any OpenAI-compatible base URL.",
  },
];

export function findBuiltinProvider(id: string): ProviderDefinition | undefined {
  return BUILTIN_PROVIDERS.find((provider) => provider.id === id);
}
