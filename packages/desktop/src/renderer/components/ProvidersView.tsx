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

interface ProvidersViewProps {
  providers: Provider[];
  accounts: Account[];
  environmentCreds: Account[];
  onSaveCredential: (providerId: string, label: string, key: string) => void;
  onRemoveCredential: (providerId: string) => void;
}

function TrashIcon({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 16, height: 16 }}><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>;
}

function CheckIcon({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 16, height: 16 }}><polyline points="20 6 9 17 4 12"/></svg>;
}

function ExternalLinkIcon({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 16, height: 16 }}><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>;
}

function ProtocolBadge({ protocol }: { protocol: string }) {
  const colors: Record<string, { bg: string; text: string }> = {
    "openai-compatible": { bg: "rgba(59, 130, 246, 0.15)", text: "#3b82f6" },
    "anthropic": { bg: "rgba(251, 191, 36, 0.15)", text: "#fbbf24" },
    "google": { bg: "rgba(34, 197, 94, 0.15)", text: "#22c55e" },
  };
  const style = colors[protocol] || { bg: "rgba(107, 114, 128, 0.15)", text: "#6b7280" };
  return (
    <span className="badge" style={{ background: style.bg, color: style.text }}>
      {protocol}
    </span>
  );
}

export function ProvidersView({ providers, accounts, environmentCreds, onSaveCredential, onRemoveCredential }: ProvidersViewProps) {
  const [showCredentialDialog, setShowCredentialDialog] = useState(false);
  const [credProviderId, setCredProviderId] = useState("");
  const [credLabel, setCredLabel] = useState("");
  const [credKey, setCredKey] = useState("");
  const [showKey, setShowKey] = useState(false);

  const handleSaveCredential = () => {
    if (credProviderId && credLabel && credKey) {
      onSaveCredential(credProviderId, credLabel, credKey);
      setShowCredentialDialog(false);
      setCredProviderId("");
      setCredLabel("");
      setCredKey("");
    }
  };

  return (
    <div style={{ padding: "24px", maxWidth: "900px", margin: "0 auto" }}>
      <div style={{ marginBottom: "24px" }}>
        <h1 style={{ fontSize: "1.5rem", fontWeight: 700, marginBottom: "8px" }}>Providers</h1>
        <p style={{ color: "var(--text-muted)" }}>Configure API providers and manage credentials</p>
      </div>

      <div className="tabs">
        <button className="tab active">All Providers</button>
        <button className="tab">Connected</button>
        <button className="tab">Available</button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: "16px" }}>
        {providers.map(provider => {
          const account = accounts.find(a => a.provider === provider.id);
          const envCred = environmentCreds.find(a => a.provider === provider.id);
          const hasCredential = !!account || !!envCred;
          const credential = account || envCred;
          const isConnected = hasCredential;

          return (
            <div key={provider.id} className="card" style={{ display: "flex", flexDirection: "column" }}>
              <div className="card-header" style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <div style={{
                    width: "40px",
                    height: "40px",
                    borderRadius: "var(--radius-md)",
                    background: isConnected ? "rgba(0, 184, 107, 0.15)" : "var(--bg-tertiary)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: isConnected ? "#00b86b" : "var(--text-muted)",
                  }}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="2" y="3" width="20" height="14" rx="2"/>
                      <path d="M8 21h8M12 17v4"/>
                    </svg>
                  </div>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "1rem" }}>{provider.label}</div>
                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{provider.note}</div>
                  </div>
                </div>
                <ProtocolBadge protocol={provider.protocol} />
              </div>

              <div className="card-body" style={{ flex: 1, display: "flex", flexDirection: "column", gap: "12px" }}>
                <div style={{ fontSize: "0.8125rem", color: "var(--text-secondary)" }}>
                  <strong>Endpoint:</strong> <code style={{ fontSize: "0.75rem", background: "var(--bg-tertiary)", padding: "2px 6px", borderRadius: "var(--radius-sm)" }}>{provider.baseUrl || "Not configured"}</code>
                </div>

                {provider.requiresKey && (
                  <div style={{ fontSize: "0.8125rem", color: "var(--text-secondary)" }}>
                    <strong>Auth:</strong> API key required
                  </div>
                )}

                {!provider.requiresKey && (
                  <div style={{ fontSize: "0.8125rem", color: "var(--text-secondary)" }}>
                    <strong>Auth:</strong> No key required
                  </div>
                )}

                <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "auto" }}>
                  {isConnected ? (
                    <div style={{ display: "flex", gap: "8px" }}>
                      <span className="badge badge-success" style={{ flex: 1, textAlign: "center", padding: "8px" }}>
                        Connected
                        {credential && <span style={{ marginLeft: "8px", fontWeight: 400 }}>({credential.fingerprint})</span>}
                      </span>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => onRemoveCredential(provider.id)}
                        title="Remove credential"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                      </button>
                    </div>
                  ) : (
                    <button className="btn btn-primary" style={{ width: "100%" }} onClick={() => console.log("Add credential for", provider.id)}>
                      Add Credential
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}