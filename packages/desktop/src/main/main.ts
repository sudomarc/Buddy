import { app, BrowserWindow, ipcMain, dialog, shell } from "electron";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  readConfig, writeConfig,
  resolveProviderDefinition, listProviders, findBuiltinProvider, resolveCredential,
  openCredentialVault, loadVaultAuth, emptyAuthStore,
  ProviderDefinition, ProviderProtocol,
  createTools,
} from "@buddy/cli";
import { OpenAICompatibleProvider, AnthropicProvider, GoogleProvider, AgentRuntime, type CredentialVaultService, createRecoveryManager, InMemoryOperationStore, GUIConfirmationUI, createTaskScheduler, TaskScheduler } from "@buddy/core";
import type { AuthStore } from "@buddy/cli";
import { EncryptedMemoryStore, FileVaultConfig } from "@buddy/core";
import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";

const __dirname = join(fileURLToPath(import.meta.url), "..");

let mainWindow: BrowserWindow | null = null;
let memoryStore: EncryptedMemoryStore | null = null;
let credentialVault: CredentialVaultService | null = null;
let authStore: AuthStore = emptyAuthStore();
let recoveryManager: import("@buddy/core").RecoveryManager | null = null;
let confirmationUI: GUIConfirmationUI | null = null;
let taskScheduler: TaskScheduler | null = null;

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

async function initializeCredentialVault(): Promise<void> {
  try {
    credentialVault = await openCredentialVault();
    const loaded = await loadVaultAuth(credentialVault);
    authStore = loaded.auth;
    if (loaded.warning) console.warn("BUDDY credential migration warning: " + loaded.warning);
  } catch {
    credentialVault = null;
    authStore = emptyAuthStore();
    console.warn("BUDDY OS credential vault unavailable. Saved auth.json keys will not be loaded; environment keys remain available.");
  }
}

async function refreshAuthStore(): Promise<AuthStore> {
  if (!credentialVault) { authStore = emptyAuthStore(); return authStore; }
  try {
    const loaded = await loadVaultAuth(credentialVault);
    authStore = loaded.auth;
    if (loaded.warning) console.warn("BUDDY credential migration warning: " + loaded.warning);
  } catch {
    authStore = emptyAuthStore();
  }
  return authStore;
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

async function initializeRecoveryManager(): Promise<void> {
  const appDataPath = app.getPath("userData");
  const operationStore = new InMemoryOperationStore();
  // Note: For desktop, we use InMemoryOperationStore with autoRecoverOnStartup
  // In a full implementation, we'd use a persistent store like ElectronOperationStore
  recoveryManager = createRecoveryManager({ autoRecoverOnStartup: true }, operationStore);
  await recoveryManager.start();
}

async function initializeConfirmationUI(): Promise<void> {
  confirmationUI = new GUIConfirmationUI(() => mainWindow);
  // The GUIConfirmationUI uses IPC to show modal dialogs
}

async function initializeTaskScheduler(): Promise<void> {
  const appDataPath = app.getPath("userData");
  taskScheduler = createTaskScheduler({
    persistTasks: true,
    persistencePath: join(appDataPath, "tasks.json"),
  });
  await taskScheduler.start();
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
  await initializeCredentialVault();
  await initializeMemoryStore();
  await initializeRecoveryManager();
  await initializeConfirmationUI();
  await initializeTaskScheduler();
  await createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// Stop recovery manager and scheduler on app quit
app.on("will-quit", async () => {
  if (recoveryManager) {
    await recoveryManager.stop();
  }
  if (taskScheduler) {
    await taskScheduler.stop();
  }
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
  const auth = await refreshAuthStore();
  const providers = listProviders(config);
  const accounts = Object.entries(auth.accounts).map(([id, account]) => ({
    provider: id,
    label: account.label,
    type: account.type,
    source: "vault",
    fingerprint: createHash("sha256").update(account.key).digest("hex").slice(0, 12),
    savedAt: account.updatedAt,
  }));
  const environment = providers
    .filter((provider) => !(provider.id in auth.accounts))
    .flatMap((provider: ProviderDefinition) => {
      const credential = resolveCredential(provider, emptyAuthStore(), process.env);
      return credential.source === "environment" && credential.envName
        ? [{ provider: provider.id, label: provider.label, type: "api-key", source: "environment", env: credential.envName, fingerprint: credential.fingerprint ?? "", savedAt: "" }]
        : [];
    });
  return { accounts, environment };
});

ipcMain.handle("auth:save", async (_event, data: { providerId: string; label: string; key: string }) => {
  if (!credentialVault) throw new Error("A verified OS credential vault is unavailable. No plaintext credential was stored.");
  const now = new Date().toISOString();
  const previous = authStore.accounts[data.providerId];
  await credentialVault.storeCredential({
    id: data.providerId,
    label: data.label,
    secret: data.key,
    metadata: { provider: data.providerId },
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  });
  const saved = await credentialVault.getCredential(data.providerId);
  if (!saved || saved.secret !== data.key) throw new Error("OS keyring read-back verification failed.");
  authStore.accounts[data.providerId] = {
    providerId: saved.id, label: saved.label, type: "api-key", key: saved.secret,
    createdAt: saved.createdAt, updatedAt: saved.updatedAt,
  };
  return { ok: true };
});

ipcMain.handle("auth:remove", async (_event, providerId: string) => {
  if (!credentialVault) return { ok: false };
  const removed = await credentialVault.deleteCredential(providerId);
  delete authStore.accounts[providerId];
  return { ok: removed };
});

ipcMain.handle("auth:clear", async () => {
  if (!credentialVault) return { ok: false };
  const stored = await credentialVault.listCredentials();
  for (const entry of stored) await credentialVault.deleteCredential(entry.id);
  authStore = emptyAuthStore();
  return { ok: true };
});


ipcMain.handle("models:list", async (_event, providerId: string) => {
  const config = await readConfig();
  const auth = await refreshAuthStore();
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
  const auth = await refreshAuthStore();
  const providerDef = resolveProviderDefinition(config, data.providerId);
  if (!providerDef) throw new Error(`Unknown provider: ${data.providerId}`);

  const credential = resolveCredential(providerDef, auth, process.env);
  const adapter = getProviderAdapter(providerDef.id, providerDef.baseUrl, credential);

  const { tools, policy } = createTools();

  // Use recovery manager and confirmation UI if available
  const buddy = new AgentRuntime(adapter, tools, policy, data.maxSteps, recoveryManager ?? undefined, confirmationUI ?? undefined);
  const result = await buddy.run({
    userId: data.userId,
    model: data.model,
    messages: data.messages,
  });

  return result;
});

// Note: The GUIConfirmationUI handles confirmation requests internally via IPC
// The renderer will listen for "confirmation:request" and send "confirmation:response"

// Scheduler IPC handlers
ipcMain.handle("scheduler:create", async (_event, data: {
  name: string;
  description: string;
  tool: string;
  arguments: Record<string, unknown>;
  recurrence: any;
  priority?: string;
  maxFailures?: number;
  tags?: string[];
  metadata?: Record<string, unknown>;
}) => {
  if (!taskScheduler) throw new Error("Task scheduler not initialized");
  const task = await taskScheduler.createTask({
    ...data,
    priority: data.priority ?? "normal",
    maxFailures: data.maxFailures ?? 3,
    tags: data.tags ?? [],
    metadata: data.metadata ?? {},
    status: "pending",
    enabled: true,
  });
  return task;
});

ipcMain.handle("scheduler:list", async () => {
  if (!taskScheduler) throw new Error("Task scheduler not initialized");
  return taskScheduler.getAllTasks();
});

ipcMain.handle("scheduler:run", async (_event, id: string) => {
  if (!taskScheduler) throw new Error("Task scheduler not initialized");
  return taskScheduler.runTaskNow(id);
});

ipcMain.handle("scheduler:remove", async (_event, id: string) => {
  if (!taskScheduler) throw new Error("Task scheduler not initialized");
  return taskScheduler.deleteTask(id);
});

ipcMain.handle("scheduler:enable", async (_event, id: string) => {
  if (!taskScheduler) throw new Error("Task scheduler not initialized");
  return taskScheduler.enableTask(id);
});

ipcMain.handle("scheduler:disable", async (_event, id: string) => {
  if (!taskScheduler) throw new Error("Task scheduler not initialized");
  return taskScheduler.disableTask(id);
});

ipcMain.handle("scheduler:getStats", async () => {
  if (!taskScheduler) throw new Error("Task scheduler not initialized");
  return taskScheduler.getStats();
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