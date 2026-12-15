import React, { useState, useEffect, useCallback } from "react";
import { ChatView } from "./components/ChatView";
import { Sidebar } from "./components/Sidebar";
import { SettingsView } from "./components/SettingsView";
import { ProvidersView } from "./components/ProvidersView";
import { MemoryView } from "./components/MemoryView";

type View = "chat" | "providers" | "memory" | "settings";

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

interface Model {
  id: string;
  displayName?: string;
  capabilities: string[];
  pricing?: string;
  contextWindow?: number;
}

interface MemoryRecord {
  id: string;
  userId: string;
  content: string;
  category: string;
  createdAt: string;
  updatedAt: string;
  source?: string;
}

declare global {
  interface Window {
    buddyApi: {
      config: { get: () => Promise<any>; set: (config: any) => Promise<any> };
      providers: { list: () => Promise<Provider[]>; getBuiltin: (id: string) => Promise<Provider | undefined> };
      auth: { list: () => Promise<{ accounts: Account[]; environment: Account[] }>; save: (data: { providerId: string; label: string; key: string }) => Promise<any>; remove: (providerId: string) => Promise<any>; clear: () => Promise<any> };
      models: { list: (providerId: string) => Promise<Model[]> };
      memory: { list: (userId: string) => Promise<MemoryRecord[]>; get: (userId: string, id: string) => Promise<MemoryRecord | undefined>; create: (input: any) => Promise<MemoryRecord>; update: (userId: string, id: string, content: string) => Promise<MemoryRecord | undefined>; delete: (userId: string, id: string) => Promise<boolean>; search: (userId: string, query: string) => Promise<MemoryRecord[]> };
      chat: { send: (data: { userId: string; model: string; providerId: string; messages: any[]; maxSteps: number }) => Promise<any> };
      dialog: { showOpen: () => Promise<string[]>; showSave: () => Promise<string | undefined> };
      shell: { openExternal: (url: string) => Promise<void> };
      app: { getVersion: () => Promise<string> };
    };
  }
}

export function App() {
  const [view, setView] = useState<View>("chat");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [environmentCreds, setEnvironmentCreds] = useState<Account[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<string>("");
  const [selectedModel, setSelectedModel] = useState<string>("");
  const [config, setConfig] = useState<any>({});
  const [version, setVersion] = useState("");

  useEffect(() => {
    loadInitialData();
  }, []);

  const loadInitialData = async () => {
    try {
      const [providersData, authData, configData, versionData] = await Promise.all([
        window.buddyApi.providers.list(),
        window.buddyApi.auth.list(),
        window.buddyApi.config.get(),
        window.buddyApi.app.getVersion(),
      ]);
      setProviders(providersData);
      setAccounts(authData.accounts);
      setEnvironmentCreds(authData.environment);
      setConfig(configData);
      setVersion(versionData);

      if (configData.provider) {
        setSelectedProvider(configData.provider);
        await loadModels(configData.provider);
      }
      if (configData.model) {
        setSelectedModel(configData.model);
      }
    } catch (error) {
      console.error("Failed to load initial data:", error);
    }
  };

  const loadModels = async (providerId: string) => {
    try {
      const modelsData = await window.buddyApi.models.list(providerId);
      setModels(modelsData);
      if (modelsData.length > 0 && !modelsData.find(m => m.id === config.model)) {
        setSelectedModel(modelsData[0].id);
      }
    } catch (error) {
      console.error("Failed to load models:", error);
      setModels([]);
    }
  };

  const handleProviderChange = async (providerId: string) => {
    setSelectedProvider(providerId);
    await window.buddyApi.config.set({ ...config, provider: providerId });
    await loadModels(providerId);
  };

  const handleModelChange = async (modelId: string) => {
    setSelectedModel(modelId);
    await window.buddyApi.config.set({ ...config, model: modelId });
  };

  const handleSaveCredential = async (providerId: string, label: string, key: string) => {
    await window.buddyApi.auth.save({ providerId, label, key });
    const authData = await window.buddyApi.auth.list();
    setAccounts(authData.accounts);
    setEnvironmentCreds(authData.environment);
  };

  const handleRemoveCredential = async (providerId: string) => {
    await window.buddyApi.auth.remove(providerId);
    const authData = await window.buddyApi.auth.list();
    setAccounts(authData.accounts);
    setEnvironmentCreds(authData.environment);
  };

  return (
    <div className="app" data-theme="light">
      <header className="app-header">
        <div className="app-title">
          <svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect width="32" height="32" rx="8" fill="currentColor"/>
            <path d="M8 12h16M8 16h12M8 20h16" stroke="white" strokeWidth="2" strokeLinecap="round"/>
          </svg>
          BUDDY Desktop
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>v{version}</span>
        </div>
      </header>

      <main className="app-main">
        <aside className={`sidebar ${sidebarOpen ? "open" : ""}`} style={{ width: sidebarOpen || window.innerWidth > 768 ? 280 : 0 }}>
          <Sidebar
            view={view}
            setView={setView}
            providers={providers}
            accounts={accounts}
            environmentCreds={environmentCreds}
            selectedProvider={selectedProvider}
            selectedModel={selectedModel}
            models={models}
            onProviderChange={handleProviderChange}
            onModelChange={handleModelChange}
            onSaveCredential={handleSaveCredential}
            onRemoveCredential={handleRemoveCredential}
          />
        </aside>

        <div className="chat-area">
          {view === "chat" && (
            <ChatView
              userId="desktop-user"
              providerId={selectedProvider}
              modelId={selectedModel}
              models={models}
              providers={providers}
              config={config}
            />
          )}
          {view === "providers" && <ProvidersView providers={providers} accounts={accounts} environmentCreds={environmentCreds} onSaveCredential={handleSaveCredential} onRemoveCredential={handleRemoveCredential} />}
          {view === "memory" && <MemoryView userId="desktop-user" />}
          {view === "settings" && <SettingsView config={config} version={version} />}
        </div>
      </main>
    </div>
  );
}