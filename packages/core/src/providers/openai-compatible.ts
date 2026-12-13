import {
  ProviderError,
  type ChatMessage,
  type ChatProvider,
  type ModelInfo,
  type ProviderRequest,
  type ProviderResponse,
} from "./types.js";

export interface OpenAICompatibleOptions {
  /** Base URL, for example https://api.openai.com/v1 or a compatible local endpoint. */
  baseUrl: string;
  /** Keep credentials in the caller's secure runtime store; never persist them here. */
  apiKey?: string;
  providerId?: string;
  fetchImpl?: typeof fetch;
}

interface ModelsPayload {
  data?: Array<{ id?: unknown; owned_by?: unknown }>;
}

interface CompletionPayload {
  choices?: Array<{
    finish_reason?: unknown;
    message?: {
      role?: unknown;
      content?: unknown;
      tool_calls?: Array<{
        id?: unknown;
        function?: { name?: unknown; arguments?: unknown };
      }>;
    };
  }>;
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
  error?: { message?: unknown };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ProviderError("Provider returned an invalid JSON object.");
  }
  return value as Record<string, unknown>;
}

function readString(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

export class OpenAICompatibleProvider implements ChatProvider {
  readonly id: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly apiKey?: string;

  constructor(options: OpenAICompatibleOptions) {
    const baseUrl = options.baseUrl.trim().replace(/\/+$/, "");
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(baseUrl);
    } catch {
      throw new TypeError("baseUrl must be an absolute HTTP(S) URL.");
    }
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      throw new TypeError("baseUrl must use HTTP or HTTPS.");
    }
    if (parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash) {
      throw new TypeError("baseUrl must not contain credentials, query parameters, or a fragment.");
    }
    const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
    if (parsedUrl.protocol !== "https:" && !loopbackHosts.has(parsedUrl.hostname)) {
      throw new TypeError("Remote provider endpoints must use HTTPS; HTTP is allowed only for loopback development endpoints.");
    }
    this.baseUrl = parsedUrl.toString().replace(/\/+$/, "");
    this.apiKey = options.apiKey?.trim() || undefined;
    this.id = options.providerId?.trim() || "openai-compatible";
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    const payload = await this.request<ModelsPayload>("/models", {
      method: "GET",
      signal,
    });
    if (!Array.isArray(payload.data)) {
      throw new ProviderError("Provider model response did not contain a data array.");
    }

    return payload.data.flatMap((entry): ModelInfo[] => {
      if (typeof entry.id !== "string" || entry.id.length === 0) return [];
      return [{ id: entry.id, capabilities: ["chat"], pricing: "unknown" }];
    });
  }

  async complete(request: ProviderRequest): Promise<ProviderResponse> {
    if (!request.model.trim()) throw new TypeError("A model identifier is required.");
    if (request.messages.length === 0) throw new TypeError("At least one message is required.");

    const body: Record<string, unknown> = {
      model: request.model,
      messages: request.messages.map(toWireMessage),
    };
    if (request.temperature !== undefined) body.temperature = request.temperature;
    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((tool) => ({
        type: "function",
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        },
      }));
    }

    const payload = await this.request<CompletionPayload>("/chat/completions", {
      method: "POST",
      body: JSON.stringify(body),
      signal: request.signal,
    });

    const choice = payload.choices?.[0];
    if (!choice?.message) throw new ProviderError("Provider returned no completion choice.");

    const rawMessage = choice.message;
    const toolCalls = (rawMessage.tool_calls ?? []).map((call) => {
      const id = readString(call.id, "");
      const name = readString(call.function?.name, "");
      const rawArgs = call.function?.arguments;
      if (!id || !name || typeof rawArgs !== "string") {
        throw new ProviderError("Provider returned a malformed tool call.");
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawArgs);
      } catch (cause) {
        throw new ProviderError(`Provider returned invalid JSON arguments for tool '${name}'.`, undefined, { cause });
      }
      const args = asRecord(parsed);
      return { id, name, arguments: args };
    });

    const message: ChatMessage = {
      role: "assistant",
      content: typeof rawMessage.content === "string" ? rawMessage.content : "",
    };
    if (toolCalls.length > 0) message.toolCalls = toolCalls;

    const usage: NonNullable<ProviderResponse["usage"]> = {};
    if (typeof payload.usage?.prompt_tokens === "number") usage.inputTokens = payload.usage.prompt_tokens;
    if (typeof payload.usage?.completion_tokens === "number") usage.outputTokens = payload.usage.completion_tokens;

    const response: ProviderResponse = {
      message,
      finishReason: readString(choice.finish_reason, "unknown"),
    };
    if (Object.keys(usage).length > 0) response.usage = usage;
    return response;
  }

  private async request<T>(
    path: string,
    init: { method: "GET" | "POST"; body?: string; signal?: AbortSignal },
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: init.method,
        headers,
        ...(init.body === undefined ? {} : { body: init.body }),
        ...(init.signal === undefined ? {} : { signal: init.signal }),
      });
    } catch (cause) {
      throw new ProviderError("Could not reach the configured AI provider.", undefined, { cause });
    }

    const text = await response.text();
    let payload: unknown;
    try {
      payload = text.length > 0 ? JSON.parse(text) : {};
    } catch (cause) {
      throw new ProviderError(`Provider returned non-JSON data (HTTP ${response.status}).`, response.status, { cause });
    }

    if (!response.ok) {
      const errorPayload = typeof payload === "object" && payload !== null
        ? (payload as CompletionPayload).error?.message
        : undefined;
      const detail = typeof errorPayload === "string" ? errorPayload : `HTTP ${response.status}`;
      throw new ProviderError(`AI provider request failed: ${detail}`, response.status);
    }

    return payload as T;
  }
}

function toWireMessage(message: ChatMessage): Record<string, unknown> {
  if (message.role === "tool") {
    if (!message.toolCallId) throw new TypeError("Tool messages require toolCallId.");
    return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
  }
  if (message.role === "assistant" && message.toolCalls?.length) {
    return {
      role: "assistant",
      content: message.content || null,
      tool_calls: message.toolCalls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: JSON.stringify(call.arguments) },
      })),
    };
  }
  return { role: message.role, content: message.content };
}
