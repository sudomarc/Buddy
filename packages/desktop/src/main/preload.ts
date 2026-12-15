import { contextBridge, ipcRenderer } from "electron";

const buddyApi = {
  config: {
    get: () => ipcRenderer.invoke("config:get"),
    set: (config: any) => ipcRenderer.invoke("config:set", config),
  },
  providers: {
    list: () => ipcRenderer.invoke("providers:list"),
    getBuiltin: (id: string) => ipcRenderer.invoke("providers:getBuiltin", id),
  },
  auth: {
    list: () => ipcRenderer.invoke("auth:list"),
    save: (data: { providerId: string; label: string; key: string }) => ipcRenderer.invoke("auth:save", data),
    remove: (providerId: string) => ipcRenderer.invoke("auth:remove", providerId),
    clear: () => ipcRenderer.invoke("auth:clear"),
  },
  models: {
    list: (providerId: string) => ipcRenderer.invoke("models:list", providerId),
  },
  memory: {
    list: (userId: string) => ipcRenderer.invoke("memory:list", userId),
    get: (userId: string, id: string) => ipcRenderer.invoke("memory:get", userId, id),
    create: (input: any) => ipcRenderer.invoke("memory:create", input),
    update: (userId: string, id: string, content: string) => ipcRenderer.invoke("memory:update", userId, id, content),
    delete: (userId: string, id: string) => ipcRenderer.invoke("memory:delete", userId, id),
    search: (userId: string, query: string) => ipcRenderer.invoke("memory:search", userId, query),
  },
  chat: {
    send: (data: { userId: string; model: string; providerId: string; messages: any[]; maxSteps: number }) =>
      ipcRenderer.invoke("chat:send", data),
  },
  dialog: {
    showOpen: () => ipcRenderer.invoke("dialog:showOpen"),
    showSave: () => ipcRenderer.invoke("dialog:showSave"),
  },
  shell: {
    openExternal: (url: string) => ipcRenderer.invoke("shell:openExternal", url),
  },
  app: {
    getVersion: () => ipcRenderer.invoke("app:getVersion"),
  },
};

contextBridge.exposeInMainWorld("buddyApi", buddyApi);

export type BuddyApi = typeof buddyApi;