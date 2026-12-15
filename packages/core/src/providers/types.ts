export type ModelCapability =
  | "chat"
  | "tool-calling"
  | "vision"
  | "audio-input"
  | "audio-output"
  | "streaming";

export interface ModelInfo {
  id: string;
  displayName?: string;
  capabilities: ModelCapability[];
  /** Pricing is unknown unless the provider/catalog explicitly supplies it. */
  pricing?: "free" | "paid" | "unknown";
  contextWindow?: number;
}

export type ChatRole = "system" | "user" | "assistant" | "tool";

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

/** Content part of a message - can be text or an image. */
export type MessageContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "auto" } }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } };

export interface ChatMessage {
  role: ChatRole;
  content: string | MessageContentPart[];
  name?: string;
  toolCallId?: string;
  toolCalls?: ToolCall[];
}

export interface ToolDefinition {
  name: string;
  description: string;
  /** JSON Schema object used by the model provider. */
  parameters: Record<string, unknown>;
}

export interface ProviderRequest {
  model: string;
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  temperature?: number;
  signal?: AbortSignal;
}

export interface ProviderResponse {
  message: ChatMessage;
  finishReason: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
  };
}

/** Callbacks used by providers that can deliver a completion incrementally. */
export interface ProviderStreamHandlers {
  /** Called with each incremental fragment of assistant text. */
  onTextDelta?: (delta: string) => void;
}

export interface ChatProvider {
  readonly id: string;
  listModels(signal?: AbortSignal): Promise<ModelInfo[]>;
  complete(request: ProviderRequest): Promise<ProviderResponse>;
  /**
   * Optional incremental delivery of the same completion `complete()` returns.
   * A provider that does not implement it is driven through `complete()` by the
   * agent runtime, so capability support is never assumed.
   */
  stream?(request: ProviderRequest, handlers: ProviderStreamHandlers): Promise<ProviderResponse>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "ProviderError";
  }
}
