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

export interface GoogleOptions {
  /** Base URL, for example https://generativelanguage.googleapis.com/v1beta. */
  baseUrl: string;
  /** Keep credentials in the caller's secure runtime store; never persist them here. */
  apiKey?: string;
  providerId?: string;
  fetchImpl?: typeof fetch;
}

interface GoogleContent {
  role: "user" | "model";
  parts: Array<{ text: string } | { inline_data: { mime_type: string; data: string } } | { function_call: { name: string; args: Record<string, unknown> } } | { function_response: { name: string; response: Record<string, unknown> } }>;
}

interface GoogleTool {
  function_declarations: Array<{
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  }>;
}

interface GoogleRequest {
  contents: GoogleContent[];
  system_instruction?: { parts: Array<{ text: string } | { inline_data: { mime_type: string; data: string } }> };
  tools?: GoogleTool[];
  generationConfig?: {
    temperature?: number;
    maxOutputTokens?: number;
    topP?: number;
    topK?: number;
  };
}

interface GoogleResponse {
  candidates: Array<{
    content: GoogleContent;
    finishReason: "STOP" | "MAX_TOKENS" | "SAFETY" | "RECITATION" | "OTHER";
    index: number;
    safetyRatings: Array<{ category: string; probability: string }>;
  }>;
  usageMetadata?: { promptTokenCount: number; candidatesTokenCount: number; totalTokenCount: number };
}

interface GoogleStreamResponse {
  candidates: Array<{
    content: GoogleContent;
    finishReason?: string;
    index: number;
  }>;
  usageMetadata?: { promptTokenCount: number; candidatesTokenCount: number; totalTokenCount: number };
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

function toGoogleContent(message: ChatMessage): GoogleContent {
  if (message.role === "tool") {
    return {
      role: "user",
      parts: [
        {
          function_response: {
            name: message.toolCallId ?? "unknown",
            response: { result: message.content },
          },
        },
      ],
    };
  }
  if (message.role === "assistant" && message.toolCalls?.length) {
    const parts: GoogleContent["parts"] = [];
    if (message.content) {
      if (typeof message.content === "string") {
        parts.push({ text: message.content });
      } else {
        for (const part of message.content) {
          if (part.type === "text") {
            parts.push({ text: part.text });
          } else if (part.type === "image") {
            parts.push({
              inline_data: {
                mime_type: part.source.media_type,
                data: part.source.data,
              },
            });
          } else if (part.type === "image_url") {
            parts.push({
              inline_data: {
                mime_type: "image/jpeg",
                data: extractBase64FromDataUrl(part.image_url.url),
              },
            });
          }
        }
      }
    }
    for (const call of message.toolCalls) {
      parts.push({
        function_call: {
          name: call.name,
          args: call.arguments,
        },
      });
    }
    return { role: "model", parts };
  }

  if (Array.isArray(message.content)) {
    const parts: GoogleContent["parts"] = [];
    for (const part of message.content) {
      if (part.type === "text") {
        parts.push({ text: part.text });
      } else if (part.type === "image") {
        parts.push({
          inline_data: {
            mime_type: part.source.media_type,
            data: part.source.data,
          },
        });
      } else if (part.type === "image_url") {
        parts.push({
          inline_data: {
            mime_type: "image/jpeg",
            data: extractBase64FromDataUrl(part.image_url.url),
          },
        });
      }
    }
    const role = message.role === "system" ? "user" : message.role === "assistant" ? "model" : message.role;
    return { role, parts };
  }
  const role = message.role === "system" ? "user" : message.role === "assistant" ? "model" : message.role;
  return { role, parts: [{ text: typeof message.content === "string" ? message.content : "" }] };
}

function extractBase64FromDataUrl(dataUrl: string): string {
  const match = dataUrl.match(/^data:[^;]+;base64,(.+)$/);
  if (!match || !match[1]) throw new Error("Invalid data URL format");
  return match[1];
}

function fromGoogleResponse(response: GoogleResponse): ProviderResponse {
  const candidate = response.candidates[0];
  if (!candidate) throw new ProviderError("Provider returned no candidates.");

  const textParts = candidate.content.parts.filter((p): p is { text: string } => "text" in p);
  const content = textParts.map((p) => p.text).join("");

  const toolCalls = candidate.content.parts
    .filter((p): p is { function_call: { name: string; args: Record<string, unknown> } } => "function_call" in p)
    .map((p) => ({
      id: `call-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      name: p.function_call.name,
      arguments: p.function_call.args,
    }));

  const message: ChatMessage = {
    role: "assistant",
    content,
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
  };

  const finishReasonMap: Record<string, string> = {
    STOP: "stop",
    MAX_TOKENS: "max_tokens",
    SAFETY: "safety",
    RECITATION: "recitation",
    OTHER: "other",
  };

  return {
    message,
    finishReason: finishReasonMap[candidate.finishReason] ?? "unknown",
    usage: response.usageMetadata
      ? { inputTokens: response.usageMetadata.promptTokenCount, outputTokens: response.usageMetadata.candidatesTokenCount }
      : undefined,
  };
}

export class GoogleProvider implements ChatProvider {
  readonly id: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly apiKey?: string;

  constructor(options: GoogleOptions) {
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
    this.id = options.providerId?.trim() || "google";
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    // Google doesn't have a standard /models endpoint; return known models
    return [
      { id: "gemini-1.5-pro", displayName: "Gemini 1.5 Pro", capabilities: ["chat", "tool-calling", "vision", "streaming"], pricing: "paid", contextWindow: 2000000 },
      { id: "gemini-1.5-flash", displayName: "Gemini 1.5 Flash", capabilities: ["chat", "tool-calling", "vision", "streaming"], pricing: "paid", contextWindow: 1000000 },
      { id: "gemini-1.0-pro", displayName: "Gemini 1.0 Pro", capabilities: ["chat", "tool-calling", "vision", "streaming"], pricing: "paid", contextWindow: 32000 },
      { id: "gemini-1.0-pro-vision", displayName: "Gemini 1.0 Pro Vision", capabilities: ["chat", "tool-calling", "vision", "streaming"], pricing: "paid", contextWindow: 16000 },
    ];
  }

  async complete(request: ProviderRequest): Promise<ProviderResponse> {
    const body = this.buildBody(request);
    const url = `${this.baseUrl}/models/${request.model}:generateContent${this.apiKey ? `?key=${this.apiKey}` : ""}`;
    const response = await this.send(url, {
      method: "POST",
      body: JSON.stringify(body),
      signal: request.signal,
    });
    return this.parseResponse(response);
  }

  async stream(request: ProviderRequest, handlers: ProviderStreamHandlers): Promise<ProviderResponse> {
    const body = this.buildBody(request);
    const url = `${this.baseUrl}/models/${request.model}:streamGenerateContent${this.apiKey ? `?key=${this.apiKey}` : ""}`;
    const response = await this.send(url, {
      method: "POST",
      body: JSON.stringify(body),
      signal: request.signal,
      accept: "application/json",
    });

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("application/json")) {
      return this.parseResponse(response);
    }

    return this.consumeJsonStream(response, handlers, request.signal);
  }

  private buildBody(request: ProviderRequest): GoogleRequest {
    if (!request.model.trim()) throw new TypeError("A model identifier is required.");
    if (request.messages.length === 0) throw new TypeError("At least one message is required.");

    const systemMessage = request.messages.find((m) => m.role === "system");
    const contents = request.messages.filter((m) => m.role !== "system").map(toGoogleContent);

    let systemInstruction: GoogleRequest["system_instruction"] | undefined;
    if (systemMessage) {
      if (typeof systemMessage.content === "string") {
        systemInstruction = { parts: [{ text: systemMessage.content }] };
      } else {
        const parts = systemMessage.content.map((part): { text: string } | { inline_data: { mime_type: string; data: string } } => {
          if (part.type === "text") return { text: part.text };
          if (part.type === "image") {
            return { inline_data: { mime_type: part.source.media_type, data: part.source.data } };
          }
          // part.type === "image_url"
          return { inline_data: { mime_type: "image/jpeg", data: extractBase64FromDataUrl(part.image_url.url) } };
        });
        systemInstruction = { parts };
      }
    }

    const googleRequest: GoogleRequest = {
      contents,
      ...(systemInstruction ? { system_instruction: systemInstruction } : {}),
      ...(request.temperature !== undefined ? { generationConfig: { temperature: request.temperature } } : {}),
    };

    if (request.tools && request.tools.length > 0) {
      googleRequest.tools = [{
        function_declarations: request.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        })),
      }];
    }

    return googleRequest;
  }

  private async send(
    url: string,
    init: { method: "GET" | "POST"; body?: string; signal?: AbortSignal; accept?: string },
  ): Promise<Response> {
    const headers: Record<string, string> = {
      Accept: init.accept ?? "application/json",
      "Content-Type": "application/json",
    };

    try {
      return await this.fetchImpl(url, {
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
    let payload: GoogleResponse;
    try {
      payload = text.length > 0 ? JSON.parse(text) : ({} as GoogleResponse);
    } catch (cause) {
      throw new ProviderError(`Provider returned non-JSON data (HTTP ${response.status}).`, response.status, { cause });
    }

    if (!response.ok) {
      const error = (payload as any).error;
      const message = error?.message ?? `HTTP ${response.status}`;
      throw new ProviderError(`AI provider request failed: ${message}`, response.status);
    }

    return fromGoogleResponse(payload);
  }

  private async consumeJsonStream(
    response: Response,
    handlers: ProviderStreamHandlers,
    signal?: AbortSignal,
  ): Promise<ProviderResponse> {
    const body = response.body;
    if (!body) throw new ProviderError("Provider returned an empty stream.");

    const decoder = new TextDecoder();
    let content = "";
    const toolCalls: Array<{ id: string; name: string; arguments: Record<string, unknown> }> = [];
    let finishReason = "unknown";
    let usage: ProviderResponse["usage"];
    let buffer = "";

    const reader = body.getReader();
    try {
      for (;;) {
        if (signal?.aborted) throw signal.reason ?? new Error("Provider request aborted.");
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline = buffer.indexOf("\n");
        while (newline !== -1) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);

          if (line.length === 0) {
            newline = buffer.indexOf("\n");
            continue;
          }

          let payload: GoogleStreamResponse;
          try {
            payload = JSON.parse(line) as GoogleStreamResponse;
          } catch {
            newline = buffer.indexOf("\n");
            continue;
          }

          const candidate = payload.candidates?.[0];
          if (candidate) {
            for (const part of candidate.content.parts) {
              if ("text" in part && part.text) {
                content += part.text;
                handlers.onTextDelta?.(part.text);
              } else if ("function_call" in part) {
                toolCalls.push({
                  id: `call-${Date.now()}-${Math.random().toString(36).slice(2)}`,
                  name: part.function_call.name,
                  arguments: part.function_call.args,
                });
              }
            }
            if (candidate.finishReason) finishReason = candidate.finishReason;
          }
          if (payload.usageMetadata) {
            usage = { inputTokens: payload.usageMetadata.promptTokenCount, outputTokens: payload.usageMetadata.candidatesTokenCount };
          }
          newline = buffer.indexOf("\n");
        }
      }
      buffer += decoder.decode();
      if (buffer.trim().length > 0) {
        // Process remaining buffer
        for (const line of buffer.trim().split("\n")) {
          if (!line.trim()) continue;
          try {
            const payload = JSON.parse(line) as GoogleStreamResponse;
            const candidate = payload.candidates?.[0];
            if (candidate) {
              for (const part of candidate.content.parts) {
                if ("text" in part && part.text) {
                  content += part.text;
                } else if ("function_call" in part) {
                  toolCalls.push({
                    id: `call-${Date.now()}-${Math.random().toString(36).slice(2)}`,
                    name: part.function_call.name,
                    arguments: part.function_call.args,
                  });
                }
              }
            }
          } catch {
            // Ignore parse errors
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    return this.buildStreamResponse(content, toolCalls, finishReason, usage);
  }

  private buildStreamResponse(
    content: string,
    toolCalls: Array<{ id: string; name: string; arguments: Record<string, unknown> }>,
    finishReason: string,
    usage: ProviderResponse["usage"],
  ): ProviderResponse {
    const message: ChatMessage = { role: "assistant", content };
    if (toolCalls.length > 0) message.toolCalls = toolCalls;

    const response: ProviderResponse = { message, finishReason };
    if (usage) response.usage = usage;
    return response;
  }
}