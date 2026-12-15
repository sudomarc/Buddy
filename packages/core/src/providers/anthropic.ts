import type {
  ChatMessage,
  ChatProvider,
  ModelInfo,
  ModelCapability,
  ProviderRequest,
  ProviderResponse,
  ProviderStreamHandlers,
  ToolDefinition,
  MessageContentPart,
} from "./types.js";
import { ProviderError } from "./types.js";

export interface AnthropicOptions {
  /** Base URL, for example https://api.anthropic.com/v1. */
  baseUrl: string;
  /** Keep credentials in the caller's secure runtime store; never persist them here. */
  apiKey?: string;
  providerId?: string;
  fetchImpl?: typeof fetch;
}

interface AnthropicMessage {
  role: "user" | "assistant";
  content: string | Array<{ type: "text"; text: string } | { type: "image"; source: { type: "base64"; media_type: string; data: string } }>;
}

interface AnthropicRequest {
  model: string;
  max_tokens: number;
  messages: AnthropicMessage[];
  system?: string | MessageContentPart[];
  tools?: Array<{
    name: string;
    description: string;
    input_schema: Record<string, unknown>;
  }>;
  temperature?: number;
  stream?: boolean;
}

interface AnthropicResponse {
  id: string;
  type: "message";
  role: "assistant";
  content: Array<{ type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }>;
  model: string;
  stop_reason: "end_turn" | "max_tokens" | "tool_use" | "stop_sequence";
  stop_sequence: string | null;
  usage: { input_tokens: number; output_tokens: number };
}

interface AnthropicStreamEvent {
  type: "message_start" | "content_block_start" | "content_block_delta" | "content_block_stop" | "message_delta" | "message_stop";
  message?: AnthropicResponse;
  index?: number;
  content_block?: { type: "text" | "tool_use"; id?: string; name?: string; input?: Record<string, unknown> };
  delta?: { type: "text_delta"; text: string } | { type: "input_json_delta"; partial_json: string };
  usage?: { input_tokens: number; output_tokens: number };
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

function toAnthropicMessage(message: ChatMessage): AnthropicMessage {
  if (message.role === "tool") {
    return {
      role: "user",
      content: [
        {
          type: "text",
          text: `Tool result (${message.toolCallId}): ${message.content}`,
        },
      ],
    };
  }
  if (message.role === "assistant" && message.toolCalls?.length) {
    const content: AnthropicMessage["content"] = [];
    if (message.content) {
      if (typeof message.content === "string") {
        content.push({ type: "text", text: message.content });
      } else {
        // Handle multi-part content
        for (const part of message.content) {
          if (part.type === "text") {
            content.push({ type: "text", text: part.text });
          } else if (part.type === "image") {
            content.push({
              type: "image",
              source: {
                type: "base64",
                media_type: part.source.media_type,
                data: part.source.data,
              },
            });
          } else if (part.type === "image_url") {
            content.push({
              type: "image",
              source: {
                type: "base64",
                media_type: "image/jpeg",
                data: extractBase64FromDataUrl(part.image_url.url),
              },
            });
          }
        }
      }
    }
    for (const call of message.toolCalls) {
      content.push({
        type: "text",
        text: `Tool call: ${call.name}(${JSON.stringify(call.arguments)})`,
      });
    }
    return { role: "assistant", content };
  }

  if (Array.isArray(message.content)) {
    const content: AnthropicMessage["content"] = [];
    for (const part of message.content) {
      if (part.type === "text") {
        content.push({ type: "text", text: part.text });
      } else if (part.type === "image") {
        content.push({
          type: "image",
          source: {
            type: "base64",
            media_type: part.source.media_type,
            data: part.source.data,
          },
        });
      } else if (part.type === "image_url") {
        content.push({
          type: "image",
          source: {
            type: "base64",
            media_type: "image/jpeg",
            data: extractBase64FromDataUrl(part.image_url.url),
          },
        });
      }
    }
    return { role: message.role === "system" ? "user" : message.role, content };
  }
  return { role: message.role === "system" ? "user" : message.role, content: message.content };
}

function extractBase64FromDataUrl(dataUrl: string): string {
  const match = dataUrl.match(/^data:[^;]+;base64,(.+)$/);
  if (!match || !match[1]) throw new Error("Invalid data URL format");
  return match[1];
}

function fromAnthropicResponse(response: AnthropicResponse): ProviderResponse {
  const textContent = response.content
    .filter((c): c is { type: "text"; text: string } => c.type === "text")
    .map((c) => c.text)
    .join("");

  const toolCalls = response.content
    .filter((c): c is { type: "tool_use"; id: string; name: string; input: Record<string, unknown> } => c.type === "tool_use")
    .map((c) => ({ id: c.id, name: c.name, arguments: c.input }));

  const message: ChatMessage = {
    role: "assistant",
    content: textContent,
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
  };

  const finishReason = response.stop_reason === "tool_use" ? "tool_calls" : response.stop_reason;

  return {
    message,
    finishReason,
    usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
  };
}

export class AnthropicProvider implements ChatProvider {
  readonly id: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly apiKey?: string;

  constructor(options: AnthropicOptions) {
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
    this.id = options.providerId?.trim() || "anthropic";
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    // Anthropic doesn't have a standard /models endpoint; return known models
    return [
      { id: "claude-3-5-sonnet-20241022", displayName: "Claude 3.5 Sonnet", capabilities: ["chat", "tool-calling", "vision", "streaming"], pricing: "paid", contextWindow: 200000 },
      { id: "claude-3-5-haiku-20241022", displayName: "Claude 3.5 Haiku", capabilities: ["chat", "tool-calling", "vision", "streaming"], pricing: "paid", contextWindow: 200000 },
      { id: "claude-3-opus-20240229", displayName: "Claude 3 Opus", capabilities: ["chat", "tool-calling", "vision", "streaming"], pricing: "paid", contextWindow: 200000 },
      { id: "claude-3-sonnet-20240229", displayName: "Claude 3 Sonnet", capabilities: ["chat", "tool-calling", "vision", "streaming"], pricing: "paid", contextWindow: 200000 },
      { id: "claude-3-haiku-20240307", displayName: "Claude 3 Haiku", capabilities: ["chat", "tool-calling", "vision", "streaming"], pricing: "paid", contextWindow: 200000 },
    ];
  }

  async complete(request: ProviderRequest): Promise<ProviderResponse> {
    const body = this.buildBody(request);
    const response = await this.send("/messages", {
      method: "POST",
      body: JSON.stringify(body),
      signal: request.signal,
    });
    return this.parseResponse(response);
  }

  async stream(request: ProviderRequest, handlers: ProviderStreamHandlers): Promise<ProviderResponse> {
    const body = { ...this.buildBody(request), stream: true };
    const response = await this.send("/messages", {
      method: "POST",
      body: JSON.stringify(body),
      signal: request.signal,
      accept: "text/event-stream",
    });

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("text/event-stream")) {
      return this.parseResponse(response);
    }

    return this.consumeEventStream(response, handlers, request.signal);
  }

  private buildBody(request: ProviderRequest): AnthropicRequest {
    if (!request.model.trim()) throw new TypeError("A model identifier is required.");
    if (request.messages.length === 0) throw new TypeError("At least one message is required.");

    const systemMessage = request.messages.find((m) => m.role === "system");
    const messages = request.messages.filter((m) => m.role !== "system").map(toAnthropicMessage);

    const anthropicRequest: AnthropicRequest = {
      model: request.model,
      max_tokens: 4096,
      messages,
      ...(systemMessage
        ? {
            system:
              typeof systemMessage.content === "string"
                ? systemMessage.content
                : systemMessage.content.map((part) => {
                    if (part.type === "text") return { type: "text", text: part.text };
                    if (part.type === "image") {
                      return {
                        type: "image",
                        source: {
                          type: "base64",
                          media_type: part.source.media_type,
                          data: part.source.data,
                        },
                      };
                    }
                    // part.type === "image_url"
                    return {
                      type: "image",
                      source: {
                        type: "base64",
                        media_type: "image/jpeg",
                        data: extractBase64FromDataUrl(part.image_url.url),
                      },
                    };
                  }),
          }
        : {}),
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
    };

    if (request.tools && request.tools.length > 0) {
      anthropicRequest.tools = request.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        input_schema: tool.parameters,
      }));
    }

    return anthropicRequest;
  }

  private async send(
    path: string,
    init: { method: "GET" | "POST"; body?: string; signal?: AbortSignal; accept?: string },
  ): Promise<Response> {
    const headers: Record<string, string> = {
      Accept: init.accept ?? "application/json",
      "Content-Type": "application/json",
      "anthropic-version": "2023-06-01",
    };
    if (this.apiKey) headers["x-api-key"] = this.apiKey;

    try {
      return await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: init.method,
        headers,
        ...(init.body === undefined ? {} : { body: init.body }),
        ...(init.signal === undefined ? {} : { signal: init.signal }),
      });
    } catch (cause) {
      throw new ProviderError("Could not reach the configured AI provider.", undefined, { cause });
    }
  }

  private async parseResponse(response: Response): Promise<ProviderResponse> {
    const text = await response.text();
    let payload: AnthropicResponse;
    try {
      payload = text.length > 0 ? JSON.parse(text) : ({} as AnthropicResponse);
    } catch (cause) {
      throw new ProviderError(`Provider returned non-JSON data (HTTP ${response.status}).`, response.status, { cause });
    }

    if (!response.ok) {
      const error = (payload as any).error;
      const message = error?.message ?? `HTTP ${response.status}`;
      throw new ProviderError(`AI provider request failed: ${message}`, response.status);
    }

    return fromAnthropicResponse(payload);
  }

  private async consumeEventStream(
    response: Response,
    handlers: ProviderStreamHandlers,
    signal?: AbortSignal,
  ): Promise<ProviderResponse> {
    const body = response.body;
    if (!body) throw new ProviderError("Provider returned an empty event stream.");

    const decoder = new TextDecoder();
    let content = "";
    const toolCalls = new Map<number, { id: string; name: string; input: string }>();
    let finishReason = "unknown";
    let usage: ProviderResponse["usage"];
    let buffer = "";

    const consumeLine = (line: string): boolean => {
      const trimmed = line.trim();
      if (trimmed.length === 0 || !trimmed.startsWith("data:")) return false;
      const data = trimmed.slice("data:".length).trim();
      if (data === "[DONE]") return true;

      let payload: AnthropicStreamEvent;
      try {
        payload = JSON.parse(data) as AnthropicStreamEvent;
      } catch (cause) {
        throw new ProviderError("Provider returned an invalid event-stream payload.", response.status, { cause });
      }

      switch (payload.type) {
        case "content_block_delta": {
          if (payload.delta?.type === "text_delta" && payload.delta.text) {
            content += payload.delta.text;
            handlers.onTextDelta?.(payload.delta.text);
          } else if (payload.delta?.type === "input_json_delta" && payload.delta.partial_json) {
            const index = payload.index ?? 0;
            const existing = toolCalls.get(index) ?? { id: "", name: "", input: "" };
            existing.input += payload.delta.partial_json;
            toolCalls.set(index, existing);
          }
          break;
        }
        case "content_block_start": {
          if (payload.content_block?.type === "tool_use") {
            const index = payload.index ?? 0;
            const existing = toolCalls.get(index) ?? { id: "", name: "", input: "" };
            existing.id = payload.content_block.id ?? "";
            existing.name = payload.content_block.name ?? "";
            toolCalls.set(index, existing);
          }
          break;
        }
        case "message_delta": {
          if (payload.usage) {
            usage = { inputTokens: payload.usage.input_tokens, outputTokens: payload.usage.output_tokens };
          }
          break;
        }
        case "message_stop": {
          if (payload.message?.stop_reason) finishReason = payload.message.stop_reason === "tool_use" ? "tool_calls" : payload.message.stop_reason;
          break;
        }
      }
      return false;
    };

    const reader = body.getReader();
    try {
      for (;;) {
        if (signal?.aborted) throw signal.reason ?? new Error("Provider request aborted.");
        const { done, value } = await reader.read();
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
}

function buildStreamResponse(
  content: string,
  toolCalls: Map<number, { id: string; name: string; input: string }>,
  finishReason: string,
  usage: ProviderResponse["usage"],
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
        parsed = call.input.length === 0 ? {} : JSON.parse(call.input);
      } catch (cause) {
        throw new ProviderError(`Provider returned invalid JSON arguments for tool '${call.name}'.`, undefined, { cause });
      }
      return { id: call.id, name: call.name, arguments: asRecord(parsed) };
    });

  if (calls.length > 0) message.toolCalls = calls;

  const response: ProviderResponse = { message, finishReason };
  if (usage) response.usage = usage;
  return response;
}