import React, { useState } from "react";

interface Provider {
  id: string;
  label: string;
  baseUrl: string;
  protocol: string;
  requiresKey: boolean;
  local: boolean;
  note: string;
}

interface Account {
  provider: string;
  label: string;
  type: string;
  source: string;
  fingerprint: string;
  savedAt: string;
  env?: string;
}

interface SidebarProps {
  view: "chat" | "providers" | "memory" | "settings";
  setView: (view: "chat" | "providers" | "memory" | "settings") => void;
  providers: Provider[];
  accounts: Account[];
  environmentCreds: Account[];
  selectedProvider: string;
  selectedModel: string;
  models: { id: string; displayName?: string; capabilities: string[] }[];
  onProviderChange: (providerId: string) => void;
  onModelChange: (modelId: string) => void;
  onSaveCredential: (providerId: string, label: string, key: string) => void;
  onRemoveCredential: (providerId: string) => void;
}

const navItems: { id: "chat" | "providers" | "memory" | "settings"; label: string; icon: (props: { className?: string }) => React.ReactElement }[] = [
  { id: "chat", label: "Chat", icon: MessageIcon },
  { id: "providers", label: "Providers", icon: ProvidersIcon },
  { id: "memory", label: "Memory", icon: MemoryIcon },
  { id: "settings", label: "Settings", icon: SettingsIcon },
];

function MessageIcon({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>;
}
function ProvidersIcon({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>;
}
function MemoryIcon({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="16" y1="2" x2="16" y2="6"/></svg>;
}
function SettingsIcon({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06-.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2-2h.09a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2-2h.09a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2-2h.09a1.65 1.65 0 0 0-1.51 1z"/></svg>;
}

function ChevronRightIcon({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 18 15 12 9 6"/></svg>;
}

function PlusIcon({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>;
}

function TrashIcon({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>;
}

function AddCredentialButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="btn btn-primary" style={{ width: "100%" }} onClick={onClick}>
      <PlusIcon /> Add Credential
    </button>
  );
}

interface CredentialDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (providerId: string, label: string, key: string) => void;
  providers: { id: string; label: string }[];
}

function CredentialDialog({ isOpen, onClose, onSave, providers }: CredentialDialogProps) {
  const [providerId, setProviderId] = React.useState("");
  const [label, setLabel] = React.useState("");
  const [key, setKey] = React.useState("");
  const [showKey, setShowKey] = React.useState(false);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (providerId && label && key) {
      onSave(providerId, label, key);
      onClose();
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <h3>Add Credential</h3>
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Provider</label>
            <select className="form-select" value={providerId} onChange={e => setProviderId(e.target.value)} required>
              <option value="">Select provider...</option>
              {providers.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Label</label>
            <input className="form-input" type="text" value={label} onChange={e => setLabel(e.target.value)} placeholder="e.g., My OpenAI Account" required />
          </div>
          <div className="form-group">
            <label className="form-label">API Key</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input className="form-input" type={showKey ? "text" : "password"} value={key} onChange={e => setKey(e.target.value)} placeholder="Enter API key" required style={{ flex: 1 }} />
              <button type="button" className="btn btn-sm" onClick={() => setShowKey(!showKey)}>
                {showKey ? "Hide" : "Show"}
              </button>
            </div>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 20 }}>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save</button>
          </div>
        </form>
      </div>
    </div>
  );
}


export function Sidebar({
  view,
  setView,
  providers,
  accounts,
  environmentCreds,
  selectedProvider,
  selectedModel,
  models,
  onProviderChange,
  onModelChange,
  onSaveCredential,
  onRemoveCredential,
}: SidebarProps) {
  const [showCredentialDialog, setShowCredentialDialog] = React.useState(false);

  const allProviders = [
    ...providers.map(p => ({ id: p.id, label: p.label, protocol: p.protocol, requiresKey: p.requiresKey, local: p.local, note: p.note })),
    ...providers.filter(p => !accounts.find(a => a.provider === p.id)).map(p => ({ id: p.id, label: p.label, protocol: p.protocol, requiresKey: p.requiresKey, local: p.local, note: p.note })),
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <nav style={{ padding: "16px", display: "flex", flexDirection: "column", gap: 4, flex: 1 }}>
        {navItems.map(item => (
          <button
            key={item.id}
            className={`nav-item ${view === item.id ? "active" : ""}`}
            onClick={() => setView(item.id)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              padding: "10px 12px",
              border: "none",
              background: view === item.id ? "var(--bg-tertiary)" : "transparent",
              borderRadius: "var(--radius-md)",
              color: view === item.id ? "var(--accent-mineral)" : "var(--text-secondary)",
              fontSize: "0.875rem",
              fontWeight: 500,
              fontFamily: "inherit",
              cursor: "pointer",
              width: "100%",
              textAlign: "left",
              transition: "var(--transition)",
            }}
          >
            <span style={{ display: "flex" }}>{React.createElement(item.icon)}</span>
            {item.label}
          </button>
        ))}
      </nav>

      <div style={{ padding: "16px", borderTop: "1px solid var(--border-color)" }}>
        <div className="sidebar-section">
          <div className="sidebar-title">Active Provider</div>
          <select
            className="form-select"
            value={selectedProvider}
            onChange={e => onProviderChange(e.target.value)}
            disabled={providers.length === 0}
          >
            <option value="">Select a provider...</option>
            {providers.map(p => (
              <option key={p.id} value={p.id}>
                {p.label} ({p.protocol})
              </option>
            ))}
          </select>
        </div>

        <div className="sidebar-section">
          <div className="sidebar-title">Model</div>
          <select
            className="form-select"
            value={selectedModel}
            onChange={e => onModelChange(e.target.value)}
            disabled={models.length === 0}
          >
            <option value="">Select a model...</option>
            {models.map(m => (
              <option key={m.id} value={m.id}>
                {m.displayName || m.id} {m.capabilities.length ? `(${m.capabilities.join(", ")})` : ""}
              </option>
            ))}
          </select>
        </div>

        <div className="sidebar-section">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
            <div className="sidebar-title" style={{ marginBottom: 0 }}>Credentials</div>
            <AddCredentialButton onClick={() => setShowCredentialDialog(true)} />
          </div>

          {accounts.length === 0 && environmentCreds.length === 0 ? (
            <div className="empty-state" style={{ padding: "24px 16px" }}>
              <div style={{ width: "48px", height: "48px" }}>
                <ProvidersIcon className="icon" />
              </div>
              <div className="empty-state-title">No credentials</div>
              <div className="empty-state-text">Add an API key to start using providers</div>
            </div>
          ) : (
            <ul className="list">
              {accounts.map(account => (
                <li key={account.provider} className="list-item">
                  <div className="list-item-content">
                    <div className="list-item-title">{account.label}</div>
                    <div className="list-item-subtitle">
                      <span className="badge badge-success">{account.source}</span>
                      sha256:{account.fingerprint}
                    </div>
                  </div>
                  <button
                    className="btn btn-danger btn-sm"
                    onClick={() => onRemoveCredential(account.provider)}
                    title="Remove credential"
                  >
                    <TrashIcon />
                  </button>
                </li>
              ))}
              {environmentCreds.map(account => (
                <li key={account.provider} className="list-item" style={{ opacity: 0.7 }}>
                  <div className="list-item-content">
                    <div className="list-item-title">{account.label}</div>
                    <div className="list-item-subtitle">
                      <span className="badge badge-info">environment ({account.env})</span>
                      sha256:{account.fingerprint}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <CredentialDialog
            isOpen={showCredentialDialog}
            onClose={() => setShowCredentialDialog(false)}
            onSave={onSaveCredential}
            providers={allProviders.filter(p => !accounts.find(a => a.provider === p.id))}
          />
        </div>
      </div>
    </div>
  );
}

const allProviders = [
  { id: "openai", label: "OpenAI" },
  { id: "anthropic", label: "Anthropic" },
  { id: "google", label: "Google" },
  { id: "openrouter", label: "OpenRouter" },
  { id: "groq", label: "Groq" },
  { id: "deepseek", label: "DeepSeek" },
  { id: "mistral", label: "Mistral" },
  { id: "together", label: "Together AI" },
  { id: "xai", label: "xAI" },
  { id: "ollama", label: "Ollama" },
  { id: "lmstudio", label: "LM Studio" },
  { id: "vllm", label: "vLLM" },
  { id: "custom", label: "Custom" },
];

