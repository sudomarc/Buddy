import { app, BrowserWindow, ipcMain, dialog, shell } from "electron";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  readConfig, readAuth, writeConfig, writeAuth, saveAccount, removeAccount, clearAuth,
  resolveProviderDefinition, listProviders, findBuiltinProvider, resolveCredential,
  ProviderDefinition, ProviderProtocol,
  createTools,
} from "@buddy/cli";
import { OpenAICompatibleProvider, AnthropicProvider, GoogleProvider, AgentRuntime } from "@buddy/core";
import { EncryptedMemoryStore, FileVaultConfig } from "@buddy/core";
import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";

const __dirname = join(fileURLToPath(import.meta.url), "..");

let mainWindow: BrowserWindow | null = null;
let memoryStore: EncryptedMemoryStore | null = null;

async function createWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    webPreferences: {
      preload: join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
    titleBarStyle: "default",
    show: false,
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  if (process.env.NODE_ENV === "development") {
    await mainWindow.loadURL("http://localhost:5173");
    mainWindow.webContents.openDevTools();
  } else {
    await mainWindow.loadFile(join(__dirname, "..", "renderer", "index.html"));
  }
}

function getAppDataPath(): string {
  return app.getPath("userData");
}

function getMemoryDataPath(): string {
  return join(getAppDataPath(), "memory.json");
}

function getVaultConfig(): FileVaultConfig {
  const vaultDir = join(getAppDataPath(), "vault");
  return {
    authPath: join(vaultDir, "auth.json"),
    dirMode: 0o700,
    fileMode: 0o600,
  };
}

async function initializeMemoryStore(): Promise<void> {
  const { FileVault } = await import("@buddy/core");
  const dataPath = getMemoryDataPath();
  const vaultConfig = getVaultConfig();
  await mkdir(join(dataPath, ".."), { recursive: true });
  await mkdir(join(vaultConfig.authPath, ".."), { recursive: true });

  const vault = new FileVault({ appName: "buddy-desktop" }, vaultConfig);
  memoryStore = new EncryptedMemoryStore({
    dataPath,
    vault,
    appName: "buddy-desktop",
  });
  await memoryStore.initialize();
}

function getProviderAdapter(providerId: string, baseUrl: string, credential: any) {
  const provider = findBuiltinProvider(providerId);
  const protocol = provider?.protocol ?? "openai-compatible";

  switch (protocol) {
    case "anthropic":
      return new AnthropicProvider({
        baseUrl,
        providerId,
        ...(credential.key ? { apiKey: credential.key } : {}),
      });
    case "google":
      return new GoogleProvider({
        baseUrl,
        providerId,
        ...(credential.key ? { apiKey: credential.key } : {}),
      });
    case "openai-compatible":
    default:
      return new OpenAICompatibleProvider({
        baseUrl,
        providerId,
        ...(credential.key ? { apiKey: credential.key } : {}),
      });
  }
}

app.whenReady().then(async () => {
  await initializeMemoryStore();
  await createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// IPC Handlers

ipcMain.handle("config:get", async () => {
  const config = await readConfig();
  return config;
});

ipcMain.handle("config:set", async (_event, config: any) => {
  await writeConfig(config);
  return { ok: true };
});

ipcMain.handle("providers:list", async () => {
  const config = await readConfig();
  return listProviders(config);
});

ipcMain.handle("providers:getBuiltin", async (_event, id: string) => {
  return findBuiltinProvider(id);
});

ipcMain.handle("auth:list", async () => {
  const config = await readConfig();
  const auth = await readAuth();
  const providers = listProviders(config);

  const accounts = Object.entries(auth.accounts).map(([id, account]: [string, { label: string; type: string; key: string; updatedAt: string }]) => ({
    provider: id,
    label: account.label,
    type: account.type,
    source: "account",
    fingerprint: createHash("sha256").update(account.key).digest("hex").slice(0, 12),
    savedAt: account.updatedAt,
  }));

  const environment = providers
    .filter((p) => !(p.id in auth.accounts))
    .flatMap((provider: ProviderDefinition) => {
      const credential = resolveCredential(provider, auth, process.env);
      return credential.source === "environment" && credential.envName
        ? [{
            provider: provider.id,
            label: provider.label,
            type: "api-key",
            source: "environment",
            env: credential.envName,
            fingerprint: credential.fingerprint ?? "",
            savedAt: "",
          }]
        : [];
    });

  return { accounts, environment };
});

ipcMain.handle("auth:save", async (_event, data: { providerId: string; label: string; key: string }) => {
  const now = new Date().toISOString();
  const auth = await readAuth();
  const previous = auth.accounts[data.providerId];
  await saveAccount({
    providerId: data.providerId,
    label: data.label,
    type: "api-key",
    key: data.key,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  });
  return { ok: true };
});

ipcMain.handle("auth:remove", async (_event, providerId: string) => {
  const removed = await removeAccount(providerId);
  return { ok: removed };
});

ipcMain.handle("auth:clear", async () => {
  await clearAuth();
  return { ok: true };
});

ipcMain.handle("models:list", async (_event, providerId: string) => {
  const config = await readConfig();
  const auth = await readAuth();
  const provider = resolveProviderDefinition(config, providerId);
  if (!provider) throw new Error(`Unknown provider: ${providerId}`);

  const credential = resolveCredential(provider, auth, process.env);
  const adapter = getProviderAdapter(provider.id, provider.baseUrl, credential);
  const models = await adapter.listModels();
  return models;
});

ipcMain.handle("memory:list", async (_event, userId: string) => {
  if (!memoryStore) throw new Error("Memory store not initialized");
  return memoryStore.list(userId);
});

ipcMain.handle("memory:get", async (_event, userId: string, id: string) => {
  if (!memoryStore) throw new Error("Memory store not initialized");
  return memoryStore.get(userId, id);
});

ipcMain.handle("memory:create", async (_event, input: any) => {
  if (!memoryStore) throw new Error("Memory store not initialized");
  return memoryStore.create(input);
});

ipcMain.handle("memory:update", async (_event, userId: string, id: string, content: string) => {
  if (!memoryStore) throw new Error("Memory store not initialized");
  return memoryStore.update(userId, id, content);
});

ipcMain.handle("memory:delete", async (_event, userId: string, id: string) => {
  if (!memoryStore) throw new Error("Memory store not initialized");
  return memoryStore.delete(userId, id);
});

ipcMain.handle("memory:search", async (_event, userId: string, query: string) => {
  if (!memoryStore) throw new Error("Memory store not initialized");
  return memoryStore.search(userId, query);
});

ipcMain.handle("chat:send", async (_event, data: { userId: string; model: string; providerId: string; messages: any[]; maxSteps: number }) => {
  const config = await readConfig();
  const auth = await readAuth();
  const providerDef = resolveProviderDefinition(config, data.providerId);
  if (!providerDef) throw new Error(`Unknown provider: ${data.providerId}`);

  const credential = resolveCredential(providerDef, auth, process.env);
  const adapter = getProviderAdapter(providerDef.id, providerDef.baseUrl, credential);

  const { tools, policy } = createTools();

  const buddy = new AgentRuntime(adapter, tools, policy, data.maxSteps);
  const result = await buddy.run({
    userId: data.userId,
    model: data.model,
    messages: data.messages,
  });

  return result;
});

ipcMain.handle("dialog:showOpen", async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    properties: ["openFile", "multiSelections"],
  });
  return result.filePaths;
});

ipcMain.handle("dialog:showSave", async () => {
  const result = await dialog.showSaveDialog(mainWindow!);
  return result.filePath;
});

ipcMain.handle("shell:openExternal", async (_event, url: string) => {
  await shell.openExternal(url);
});

ipcMain.handle("app:getVersion", () => app.getVersion());