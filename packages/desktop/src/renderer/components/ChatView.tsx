import React, { useState, useRef, useEffect, useCallback } from "react";

interface ChatViewProps {
  userId: string;
  providerId: string;
  modelId: string;
  models: { id: string; displayName?: string; capabilities: string[] }[];
  providers: { id: string; label: string }[];
  config: any;
}

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  meta?: { provider?: string; model?: string; steps?: number };
}

export function ChatView({ userId, providerId, modelId, models, providers, config }: ChatViewProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isLoading || !providerId || !modelId) return;

    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content: input.trim(),
      timestamp: Date.now(),
    };

    setMessages(prev => [...prev, userMessage]);
    const currentInput = input;
    setInput("");
    setIsLoading(true);
    setError(null);

    try {
      const result = await window.buddyApi.chat.send({
        userId,
        model: modelId,
        providerId,
        messages: [...messages, userMessage].map(m => ({ role: m.role, content: m.content })),
        maxSteps: 8,
      });

      const assistantMessage: Message = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: result.message.content,
        timestamp: Date.now(),
        meta: { provider: providerId, model: modelId, steps: result.steps },
      };

      setMessages(prev => [...prev, assistantMessage]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send message");
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend(e);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {!providerId || !modelId ? (
        <div className="empty-state" style={{ flex: 1 }}>
          <div style={{ width: "64px", height: "64px", marginBottom: "16px", opacity: 0.5 }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: "100%", height: "100%" }}>
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
            </svg>
          </div>
          <div className="empty-state-title">Select a provider and model</div>
          <div className="empty-state-text">
            Choose a provider and model from the sidebar to start chatting
          </div>
        </div>
      ) : (
        <>
          <div className="chat-messages" role="log" aria-live="polite">
            {messages.length === 0 && (
              <div className="empty-state" style={{ flex: 1 }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: "64px", height: "64px", marginBottom: "16px", opacity: "0.5" }}>
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                </svg>
                <div className="empty-state-title">Start a conversation</div>
                <div className="empty-state-text">Type a message below to begin</div>
              </div>
            )}
            {messages.map(message => (
              <div key={message.id} className={`message ${message.role}`}>
                <div className="message-avatar">{message.role === "user" ? "U" : "B"}</div>
                <div className="message-content">
                  <div className="message-text">{message.content}</div>
                  {message.meta && (
                    <div className="message-meta">
                      <span>{message.meta.provider}</span>
                      <span>•</span>
                      <span>{message.meta.model}</span>
                      {message.meta.steps && <><span>•</span><span>{message.meta.steps} steps</span></>}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {isLoading && (
              <div className="message assistant">
                <div className="message-avatar">B</div>
                <div className="message-content" style={{ display: "flex", alignItems: "center", gap: "12px", padding: "12px 16px" }}>
                  <div className="spinner" />
                  <span style={{ color: "var(--text-muted)" }}>Thinking...</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {error && (
            <div style={{ padding: "12px 24px", background: "rgba(220, 38, 38, 0.1)", borderTop: "1px solid var(--border-color)", color: "#dc2626", fontSize: "0.875rem" }}>
              {error}
            </div>
          )}

          <form className="chat-input-area" onSubmit={handleSend}>
            <div className="chat-input-wrapper">
              <textarea
                ref={inputRef}
                className="chat-input"
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={`Chat with ${providers.find(p => p.id === providerId)?.label || "assistant"}...`}
                disabled={isLoading}
                rows={1}
                style={{ resize: "none", minHeight: "44px", maxHeight: "200px", lineHeight: "1.5" }}
              />
              <button
                type="submit"
                className="send-button"
                disabled={isLoading || !input.trim()}
                aria-label="Send message"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="22" y1="2" x2="11" y2="13"/>
                  <polygon points="22 2 15 22 11 13 2 9 22 2"/>
                </svg>
              </button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}