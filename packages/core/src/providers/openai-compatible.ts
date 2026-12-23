import {
  ProviderError,
  type ChatMessage,
  type ChatProvider,
  type ModelInfo,
  type ProviderRequest,
  type ProviderResponse,
  type ProviderStreamHandlers,
} from "./types.js";

export interface OpenAICompatibleOptions {
  /** Base URL, for example https://api.openai.com/v1 or a compatible local endpoint. */
  baseUrl: string;
  /** Keep credentials in the caller's secure runtime store; never persist them here. */
  apiKey?: string;
  providerId?: string;
  fetchImpl?: typeof fetch;
  /** Hard deadline for one provider request. Default 60s: no silent hangs. */
  timeoutMs?: number;
  /** Streaming idle deadline between chunks. Default 30s. */
  streamIdleTimeoutMs?: number;
}

export const DEFAULT_PROVIDER_TIMEOUT_MS = 60_000;
export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 30_000;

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

interface StreamPayload {
  choices?: Array<{
    finish_reason?: unknown;
    delta?: {
      content?: unknown;
      tool_calls?: Array<{
        index?: unknown;
        id?: unknown;
        type?: unknown;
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
  private readonly timeoutMs: number;
  private readonly streamIdleTimeoutMs: number;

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
    this.timeoutMs = options.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS;
    this.streamIdleTimeoutMs = options.streamIdleTimeoutMs ?? DEFAULT_STREAM_IDLE_TIMEOUT_MS;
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
    const body = this.buildBody(request);
    const payload = await this.request<CompletionPayload>("/chat/completions", {
      method: "POST",
      body: JSON.stringify(body),
      signal: request.signal,
    });
    return normalizeCompletion(payload);
  }

  /**
   * Streams the completion as server-sent events. Endpoints that ignore the
   * streaming flag and answer with a normal JSON body are handled by the same
   * normalization path, so a provider without streaming support still works.
   */
  async stream(request: ProviderRequest, handlers: ProviderStreamHandlers): Promise<ProviderResponse> {
    const body = { ...this.buildBody(request), stream: true };
    const { response, clearTimeout: clearRequestTimeout } = await this.send("/chat/completions", {
      method: "POST",
      body: JSON.stringify(body),
      signal: request.signal,
      accept: "text/event-stream",
    });
    // Headers arrived: the total deadline stops here, the idle deadline
    // between stream chunks takes over in consumeEventStream.
    clearRequestTimeout();

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("text/event-stream")) {
      const payload = await this.parseJson<CompletionPayload>(response);
      assertOk(response, payload);
      return normalizeCompletion(payload);
    }

    return this.consumeEventStream(response, handlers, request.signal);
  }

  private buildBody(request: ProviderRequest): Record<string, unknown> {
    if (!request.model.trim()) throw new TypeError("A model identifier is required.");
    if (request.messages.length === 0) throw new TypeError("At least one message is required.");

    const body: Record<string, unknown> = {
      model: request.model,
      messages: request.messages.map(toWireMessage),
    };
    if (request.temperature !== undefined) body.temperature = request.temperature;
    if (this.id === "nvidia" || this.baseUrl.includes("integrate.api.nvidia.com")) {
      // NVIDIA reasoning models think for a long time by default and the
      // reasoning stream is invisible in the TUI: the user sees silence.
      // Fast by default; models that ignore chat_template_kwargs are
      // unaffected. Output is capped so one answer cannot run forever.
      body.chat_template_kwargs = { enable_thinking: false };
      body.max_tokens = 4096;
    }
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
    return body;
  }

  private async consumeEventStream(
    response: Response,
    handlers: ProviderStreamHandlers,
    signal?: AbortSignal,
  ): Promise<ProviderResponse> {
    const body = response.body;
    if (!body) throw new ProviderError("Provider returned an empty event stream.");

    const decoder = new TextDecoder();
    const toolCalls = new Map<number, { id: string; name: string; args: string }>();
    let content = "";
    let finishReason = "unknown";
    let usage: NonNullable<ProviderResponse["usage"]> | undefined;
    let buffer = "";

    const consumeLine = (line: string): boolean => {
      const trimmed = line.trim();
      if (trimmed.length === 0 || !trimmed.startsWith("data:")) return false;
      const data = trimmed.slice("data:".length).trim();
      if (data === "[DONE]") return true;

      let payload: StreamPayload;
      try {
        payload = JSON.parse(data) as StreamPayload;
      } catch (cause) {
        throw new ProviderError("Provider returned an invalid event-stream payload.", response.status, { cause });
      }
      if (payload.error) {
        const detail = readString(payload.error.message, `HTTP ${response.status}`);
        throw new ProviderError(`AI provider request failed: ${detail}`, response.status);
      }

      const choice = payload.choices?.[0];
      const delta = choice?.delta;
      if (typeof delta?.content === "string" && delta.content.length > 0) {
        content += delta.content;
        handlers.onTextDelta?.(delta.content);
      }
      for (const [position, call] of (delta?.tool_calls ?? []).entries()) {
        const index = typeof call.index === "number" ? call.index : position;
        const existing = toolCalls.get(index) ?? { id: "", name: "", args: "" };
        if (typeof call.id === "string" && call.id.length > 0) existing.id = call.id;
        if (typeof call.function?.name === "string" && call.function.name.length > 0) {
          existing.name = call.function.name;
        }
        if (typeof call.function?.arguments === "string") existing.args += call.function.arguments;
        toolCalls.set(index, existing);
      }
      if (typeof choice?.finish_reason === "string") finishReason = choice.finish_reason;
      if (payload.usage) {
        const next: NonNullable<ProviderResponse["usage"]> = {};
        if (typeof payload.usage.prompt_tokens === "number") next.inputTokens = payload.usage.prompt_tokens;
        if (typeof payload.usage.completion_tokens === "number") next.outputTokens = payload.usage.completion_tokens;
        if (Object.keys(next).length > 0) usage = next;
      }
      return false;
    };

    const reader = body.getReader();
    try {
      for (;;) {
        if (signal?.aborted) throw signal.reason ?? new Error("Provider request aborted.");
        const { done, value } = await this.readWithIdleTimeout(reader, signal);
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline = buffer.indexOf("\n");
        while (newline !== -1) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          if (consumeLine(line)) return buildStreamResponse(content, toolCalls, finishReason, usage);
          newline = buffer.indexOf("\n");
        }
      }
      buffer += decoder.decode();
      if (buffer.trim().length > 0) consumeLine(buffer);
    } finally {
      reader.releaseLock();
    }

    return buildStreamResponse(content, toolCalls, finishReason, usage);
  }

  private async request<T>(
    path: string,
    init: { method: "GET" | "POST"; body?: string; signal?: AbortSignal },
  ): Promise<T> {
    const { response, clearTimeout: clearRequestTimeout } = await this.send(path, init);
    try {
      const payload = await this.parseJson<T>(response);
      assertOk(response, payload);
      return payload;
    } catch (cause) {
      if (cause instanceof ProviderError) throw cause;
      if (init.signal?.aborted) throw init.signal.reason ?? cause;
      throw new ProviderError(
        `AI provider request timed out after ${Math.round(this.timeoutMs / 1000)}s. Retry or switch model/provider.`,
        undefined,
        { cause },
      );
    } finally {
      clearRequestTimeout();
    }
  }

  private async readWithIdleTimeout(
    reader: ReadableStreamDefaultReader<Uint8Array>,
    signal?: AbortSignal,
  ): Promise<ReadableStreamReadResult<Uint8Array>> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const idle = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        void reader.cancel().catch(() => undefined);
        reject(new ProviderError(
          `AI provider stream timed out after ${Math.round(this.streamIdleTimeoutMs / 1000)}s without data. Retry or switch model/provider.`,
        ));
      }, this.streamIdleTimeoutMs);
    });
    try {
      return await Promise.race([reader.read(), idle]);
    } catch (cause) {
      if (signal?.aborted) throw signal.reason ?? cause;
      throw cause;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private async send(
    path: string,
    init: { method: "GET" | "POST"; body?: string; signal?: AbortSignal; accept?: string },
  ): Promise<{ response: Response; clearTimeout: () => void }> {
    const headers: Record<string, string> = { Accept: init.accept ?? "application/json" };
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error("provider timeout"));
    }, this.timeoutMs);
    const onUserAbort = () => controller.abort(init.signal?.reason ?? new Error("Provider request aborted."));
    if (init.signal) {
      if (init.signal.aborted) onUserAbort();
      else init.signal.addEventListener("abort", onUserAbort, { once: true });
    }
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: init.method,
        headers,
        ...(init.body === undefined ? {} : { body: init.body }),
        signal: controller.signal,
      });
      return {
        response,
        clearTimeout: () => {
          clearTimeout(timer);
          init.signal?.removeEventListener("abort", onUserAbort);
        },
      };
    } catch (cause) {
      clearTimeout(timer);
      init.signal?.removeEventListener("abort", onUserAbort);
      if (init.signal?.aborted) throw init.signal.reason ?? cause;
      if (timedOut) {
        throw new ProviderError(
          `AI provider request timed out after ${Math.round(this.timeoutMs / 1000)}s. Retry or switch model/provider.`,
          undefined,
          { cause },
        );
      }
      throw new ProviderError("Could not reach the configured AI provider.", undefined, { cause });
    }
  }

  private async parseJson<T>(response: Response): Promise<T> {
    const text = await response.text();
    try {
      return (text.length > 0 ? JSON.parse(text) : {}) as T;
    } catch (cause) {
      throw new ProviderError(`Provider returned non-JSON data (HTTP ${response.status}).`, response.status, { cause });
    }
  }
}

function assertOk(response: Response, payload: unknown): void {
  if (response.ok) return;
  const detail = readErrorMessage(payload) ?? `HTTP ${response.status}`;
  throw new ProviderError(`AI provider request failed: ${detail}`, response.status);
}

function readErrorMessage(payload: unknown): string | undefined {
  if (typeof payload !== "object" || payload === null) return undefined;
  const error = (payload as { error?: unknown }).error;
  if (typeof error !== "object" || error === null) return undefined;
  const message = (error as { message?: unknown }).message;
  return typeof message === "string" ? message : undefined;
}

function normalizeCompletion(payload: CompletionPayload): ProviderResponse {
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

function buildStreamResponse(
  content: string,
  toolCalls: Map<number, { id: string; name: string; args: string }>,
  finishReason: string,
  usage: NonNullable<ProviderResponse["usage"]> | undefined,
): ProviderResponse {
  const message: ChatMessage = { role: "assistant", content };
  const calls = [...toolCalls.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([, call]) => {
      if (!call.id || !call.name) {
        throw new ProviderError("Provider returned a malformed tool call.");
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(call.args.length === 0 ? "{}" : call.args);
      } catch (cause) {
        throw new ProviderError(`Provider returned invalid JSON arguments for tool '${call.name}'.`, undefined, { cause });
      }
      return { id: call.id, name: call.name, arguments: asRecord(parsed) };
    });
  if (calls.length > 0) message.toolCalls = calls;

  const response: ProviderResponse = { message, finishReason };
  if (usage && Object.keys(usage).length > 0) response.usage = usage;
  return response;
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

  // Handle multi-part content (text + images)
  if (Array.isArray(message.content)) {
    const contentParts = message.content.map((part) => {
      if (part.type === "text") {
        return { type: "text", text: part.text };
      }
      if (part.type === "image_url") {
        return { type: "image_url", image_url: { url: part.image_url.url, detail: part.image_url.detail || "auto" } };
      }
      if (part.type === "image") {
        // Convert base64 image to data URL for OpenAI-compatible API
        return { type: "image_url", image_url: { url: `data:${part.source.media_type};base64,${part.source.data}` } };
      }
      throw new TypeError(`Unknown content part type: ${(part as any).type}`);
    });
    return { role: message.role, content: contentParts };
  }

  return { role: message.role, content: message.content };
}
