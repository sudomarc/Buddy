import React, { createContext, useContext, useState, useEffect } from "react";
interface Provider {
  id: string;
  label: string;
  baseUrl: string;
  requiresKey: boolean;
  local: boolean;
  note: string;
  models?: string[];
}

interface ProvidersContextType {
  providers: Provider[];
  selectedProvider: Provider | null;
  setSelectedProvider: (provider: Provider | null) => void;
  models: string[];
  selectedModel: string | null;
  setSelectedModel: (model: string | null) => void;
  refreshProviders: () => Promise<void>;
}

export const ProvidersContext = createContext<ProvidersContextType | undefined>(undefined);

export function ProvidersProvider({ children }: { children: React.ReactNode }) {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<Provider | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState<string | null>(null);

  const refreshProviders = async () => {
    // In a real app, this would fetch from the core
    // For now, we'll use mock data
    const mockProviders = [
      { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", requiresKey: true, local: false, note: "GPT models" },
      { id: "anthropic", label: "Anthropic", baseUrl: "https://api.anthropic.com/v1", requiresKey: true, local: false, note: "Claude models" },
      { id: "google", label: "Google", baseUrl: "https://generativelanguage.googleapis.com/v1beta", requiresKey: true, local: false, note: "Gemini models" },
      { id: "ollama", label: "Ollama (local)", baseUrl: "http://127.0.0.1:11434/v1", requiresKey: false, local: true, note: "Local models" },
    ];
    setProviders(mockProviders);
  };

  useEffect(() => {
    refreshProviders();
  }, []);

  return (
    <ProvidersContext.Provider value={{ providers, selectedProvider, setSelectedProvider, models, selectedModel, setSelectedModel, refreshProviders }}>
      {children}
    </ProvidersContext.Provider>
  );
}

export function useProviders() {
  const context = useContext(ProvidersContext);
  if (!context) {
    throw new Error("useProviders must be used within a ProvidersProvider");
  }
  return context;
}