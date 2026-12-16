import React, { createContext, useContext, useState, useEffect } from "react";
import type { MemoryRecord, CreateMemoryInput } from "@buddy/core";

interface MemoryContextType {
  memories: Record<string, any>; // userId -> MemoryRecord[]
  loading: boolean;
  error: string | null;
  createMemory: (input: CreateMemoryInput) => Promise<any>;
  getMemory: (userId: string, id: string) => Promise<any>;
  updateMemory: (userId: string, id: string, content: string) => Promise<any>;
  deleteMemory: (userId: string, id: string) => Promise<boolean>;
  searchMemory: (userId: string, query: string) => Promise<any>;
  listMemories: (userId: string) => Promise<any>;
  refreshMemories: (userId: string) => Promise<void>;
}

const MemoryContext = createContext<MemoryContextType | undefined>(undefined);

export function MemoryProvider({ children, userId = "mobile-user" }: { children: React.ReactNode; userId?: string }) {
  const [memories, setMemories] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshMemories = async (uid: string = userId) => {
    setLoading(true);
    setError(null);
    try {
      // In a real app, this would call the core memory API
      // For now, we'll use mock data
      const mockMemories = [
        { id: "1", userId, content: "User prefers concise answers", category: "preference", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
        { id: "2", userId, content: "User works on TypeScript projects", category: "fact", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
        { id: "3", userId, content: "User prefers dark mode", category: "preference", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      ];
      setMemories({ [userId]: mockMemories });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load memories");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshMemories();
  }, [userId]);

  const createMemory = async (input: { id: string; userId: string; content: string; category: string; source?: string }) => {
    const newMemory = {
      ...input,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setMemories((prev) => ({
      ...prev,
      [userId]: [...(prev[userId] || []), newMemory],
    }));
    return newMemory;
  };

  const getMemory = async (uid: string, id: string) => {
    return memories[uid]?.find((m: any) => m.id === id);
  };

  const updateMemory = async (uid: string, id: string, content: string) => {
    setMemories((prev) => ({
      ...prev,
      [uid]: prev[uid]?.map((m: any) => (m.id === id ? { ...m, content, updatedAt: new Date().toISOString() } : m)) || [],
    }));
  };

  const deleteMemory = async (uid: string, id: string) => {
    setMemories((prev) => ({
      ...prev,
      [uid]: prev[uid]?.filter((m: any) => m.id !== id) || [],
    }));
    return true;
  };

  const searchMemory = async (uid: string, query: string) => {
    const userMemories = memories[uid] || [];
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    return userMemories.filter((m: any) => terms.every((term) => m.content.toLowerCase().includes(term)));
  };

  const listMemories = async (uid: string) => {
    return memories[uid] || [];
  };

  return (
    <MemoryContext.Provider
      value={{
        memories: memories[userId] || [],
        loading,
        error,
        createMemory,
        getMemory,
        updateMemory,
        deleteMemory,
        searchMemory,
        listMemories,
        refreshMemories,
      }}
    >
      {children}
    </MemoryContext.Provider>
  );
}

export function useMemory(userId: string = "mobile-user") {
  const context = useContext(MemoryContext);
  if (!context) {
    throw new Error("useMemory must be used within a MemoryProvider");
  }
  return { ...context, userId };
}