import { createHash } from "node:crypto";
import { closeSync, createReadStream, createWriteStream, openSync } from "node:fs";
import {
  access,
  chmod,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  statfs,
  writeFile,
} from "node:fs/promises";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { cpus, homedir, totalmem } from "node:os";
import { dirname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ModelCapability } from "@buddy/core";

const execFileAsync = promisify(execFile);
const GITHUB_RELEASES_URL = "https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=20";
const HF_REPOSITORY = "Qwen/Qwen3-VL-2B-Instruct-GGUF";
const MODEL_FILE = "Qwen3VL-2B-Instruct-Q4_K_M.gguf";
const MMPROJ_FILE = "mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf";
const LOCAL_AI_PROVIDER_ID = "buddy-local";
const LOCAL_AI_BASE_URL = "http://127.0.0.1:9931/v1";
const LOCAL_AI_PORT = 9931;
const MINIMUM_MEMORY_BYTES = 6 * 1024 * 1024 * 1024;
const MINIMUM_FREE_BYTES = 2_500_000_000;
const DOWNLOAD_USER_AGENT = "BUDDY-LocalAI-Installer/1";

export interface LocalAiProgress {
  stage: string;
  downloaded?: number;
  total?: number;
}

export interface LocalAiHardwareProfile {
  platform: NodeJS.Platform;
  arch: string;
  memoryBytes: number;
  cpuCount: number;
  supported: boolean;
  reason?: string;
}

export interface LocalAiManifest {
  version: 1;
  runtimeVersion: string;
  serverPath: string;
  modelPath: string;
  mmprojPath: string;
  modelRepositorySha: string;
  modelId?: string;
  capabilities?: ModelCapability[];
}

export interface LocalAiStatus {
  supported: boolean;
  reason?: string;
  installed: boolean;
  running: boolean;
  modelInstalled: boolean;
  runtimeVersion?: string;
  modelId?: string;
  capabilities: ModelCapability[];
  baseUrl: string;
  dataDirectory: string;
}

export interface LocalAiSetupResult {
  manifest: LocalAiManifest;
  modelId: string;
  capabilities: ModelCapability[];
}

interface ReleaseAsset {
  name: string;
  size: number;
  digest: string;
  browser_download_url: string;
}

interface HuggingFaceFile {
  path: string;
  size: number;
  lfs?: { oid?: string; size?: number };
}

interface HuggingFaceModelInfo {
  sha: string;
}

interface LocalAiPidFile {
  pid: number;
  serverPath: string;
  modelPath: string;
  startedAt: string;
}

export function localAiDataDirectory(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.BUDDY_DATA_DIR?.trim();
  if (override) return join(override, "local-ai");
  const xdg = env.XDG_DATA_HOME?.trim();
  return join(xdg || join(homedir(), ".local", "share"), "buddy", "local-ai");
}

export function detectLocalAiHardware(env: NodeJS.ProcessEnv = process.env): LocalAiHardwareProfile {
  const platform = process.platform;
  const arch = process.arch;
  const memoryBytes = totalmem();
  const cpuCount = cpus().length;
  if (env.BUDDY_LOCAL_AI_DISABLE === "1") {
    return { platform, arch, memoryBytes, cpuCount, supported: false, reason: "Local AI installation is disabled by BUDDY_LOCAL_AI_DISABLE." };
  }
  if (platform !== "linux") {
    return { platform, arch, memoryBytes, cpuCount, supported: false, reason: "The bundled installer currently supports Linux only." };
  }
  if (arch !== "x64") {
    return { platform, arch, memoryBytes, cpuCount, supported: false, reason: "The bundled llama.cpp runtime is currently available for Linux x64 only." };
  }
  if (memoryBytes < MINIMUM_MEMORY_BYTES) {
    return { platform, arch, memoryBytes, cpuCount, supported: false, reason: "At least 6 GB of RAM is required for the bundled 2B vision model." };
  }
  return { platform, arch, memoryBytes, cpuCount, supported: true };
}

export function parseLlamaCpuRelease(value: unknown): { version: string; asset: ReleaseAsset } {
  if (!Array.isArray(value)) throw new Error("The llama.cpp release API returned an unexpected response.");
  for (const release of value) {
    if (!isRecord(release) || !Array.isArray(release.assets)) continue;
    const version = typeof release.tag_name === "string" ? release.tag_name : "";
    for (const entry of release.assets) {
      if (!isRecord(entry)) continue;
      const name = typeof entry.name === "string" ? entry.name : "";
      const digest = typeof entry.digest === "string" ? entry.digest : "";
      const url = typeof entry.browser_download_url === "string" ? entry.browser_download_url : "";
      const size = typeof entry.size === "number" ? entry.size : 0;
      if (!/^llama-b[0-9]+-bin-ubuntu-x64\.tar\.gz$/.test(name)) continue;
      if (!/^sha256:[a-f0-9]{64}$/.test(digest) || !url.startsWith("https://github.com/ggml-org/llama.cpp/releases/download/")) {
        throw new Error("The official llama.cpp CPU release is missing a valid SHA-256 digest or download URL.");
      }
      if (size < 1_000_000 || size > 500_000_000) throw new Error("The llama.cpp runtime archive size is outside the accepted range.");
      if (!version || !/^b[0-9]+$/.test(version)) throw new Error("The llama.cpp release tag is invalid.");
      return { version, asset: { name, size, digest: digest.slice("sha256:".length), browser_download_url: url } };
    }
  }
  throw new Error("No official prebuilt llama.cpp CPU runtime for Ubuntu x64 was found in the latest releases.");
}

export function parseHuggingFaceFiles(value: unknown): { repositorySha: string; model: { size: number; sha256: string }; mmproj: { size: number; sha256: string } } {
  if (!isRecord(value) || typeof value.sha !== "string" || !/^[a-f0-9]{40}$/.test(value.sha)) {
    throw new Error("Hugging Face did not return a valid immutable model revision.");
  }
  const filesValue = value.files;
  if (!Array.isArray(filesValue)) throw new Error("Hugging Face model metadata did not include a file list.");
  const findFile = (name: string, minSize: number, maxSize: number) => {
    const file = filesValue.find((item): item is HuggingFaceFile => isRecord(item) && item.path === name);
    const digest = file?.lfs?.oid;
    if (!file || typeof file.size !== "number" || file.size < minSize || file.size > maxSize
      || typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)) {
      throw new Error("Hugging Face metadata for " + name + " is missing a valid file size or SHA-256 digest.");
    }
    return { size: file.size, sha256: digest };
  };
  return {
    repositorySha: value.sha,
    model: findFile(MODEL_FILE, 500_000_000, 1_800_000_000),
    mmproj: findFile(MMPROJ_FILE, 200_000_000, 900_000_000),
  };
}

export function validateArchiveEntries(entries: readonly string[]): void {
  for (const entry of entries) {
    const normalized = entry.replace(/\\/g, "/");
    if (!normalized || normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) {
      throw new Error("The llama.cpp archive contains an absolute or empty path.");
    }
    const segments = normalized.split("/");
    if (segments.some((segment) => segment === "..")) {
      throw new Error("The llama.cpp archive contains a path traversal entry.");
    }
  }
}

export async function getLocalAiStatus(env: NodeJS.ProcessEnv = process.env): Promise<LocalAiStatus> {
  const hardware = detectLocalAiHardware(env);
  const directory = localAiDataDirectory(env);
  const empty: LocalAiStatus = {
    supported: hardware.supported,
    ...(hardware.reason ? { reason: hardware.reason } : {}),
    installed: false,
    running: false,
    modelInstalled: false,
    capabilities: [],
    baseUrl: LOCAL_AI_BASE_URL,
    dataDirectory: directory,
  };
  if (!hardware.supported) return empty;
  const manifest = await readManifest(env);
  if (!manifest) return empty;
  const installed = await fileExists(manifest.serverPath);
  const modelInstalled = await fileExists(manifest.modelPath) && await fileExists(manifest.mmprojPath);
  const pidFile = await readPidFile(join(directory, "server.pid.json"));
  const managedProcess = pidFile !== undefined
    && isProcessAlive(pidFile.pid)
    && await isManagedProcess(pidFile);
  const running = installed && modelInstalled && managedProcess && await isLocalAiHealthy();
  return {
    ...empty,
    installed: installed && modelInstalled,
    modelInstalled,
    running,
    runtimeVersion: manifest.runtimeVersion,
    ...(manifest.modelId ? { modelId: manifest.modelId } : {}),
    capabilities: manifest.capabilities ?? [],
  };
}

export async function installAndStartLocalAi(
  env: NodeJS.ProcessEnv = process.env,
  onProgress: (progress: LocalAiProgress) => void = () => undefined,
): Promise<LocalAiSetupResult> {
  const hardware = detectLocalAiHardware(env);
  if (!hardware.supported) throw new Error(hardware.reason ?? "This device is not supported.");
  const directory = localAiDataDirectory(env);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  const disk = await statfs(directory);
  const freeBytes = Number(disk.bavail) * Number(disk.bsize);
  if (freeBytes < MINIMUM_FREE_BYTES) {
    throw new Error("At least 2.5 GB of free disk space is required. Available: " + formatBytes(freeBytes) + ".");
  }

  onProgress({ stage: "Checking official llama.cpp releases" });
  const releaseResponse = await fetch(GITHUB_RELEASES_URL, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": DOWNLOAD_USER_AGENT },
    signal: AbortSignal.timeout(20_000),
  });
  if (!releaseResponse.ok) throw new Error("Could not read llama.cpp releases (HTTP " + releaseResponse.status + ").");
  const release = parseLlamaCpuRelease(await releaseResponse.json());
  const runtimePath = join(directory, "runtime", release.version);
  const existingServer = await findServer(runtimePath);
  let serverPath = existingServer;
  if (!serverPath) {
    const downloads = join(directory, "downloads");
    const staging = join(directory, "runtime", release.version + ".staging-" + process.pid);
    await mkdir(downloads, { recursive: true, mode: 0o700 });
    await mkdir(dirname(runtimePath), { recursive: true, mode: 0o700 });
    await rm(staging, { recursive: true, force: true });
    const archivePath = join(downloads, release.asset.name);
    onProgress({ stage: "Downloading llama.cpp " + release.version });
    await downloadVerifiedFile(release.asset.browser_download_url, archivePath, release.asset.digest, release.asset.size, onProgress);
    onProgress({ stage: "Extracting llama.cpp runtime" });
    await extractRuntimeArchive(archivePath, staging);
    await rm(archivePath, { force: true });
    serverPath = await findServer(staging);
    if (!serverPath) {
      await rm(staging, { recursive: true, force: true });
      throw new Error("The verified llama.cpp archive does not contain llama-server.");
    }
    await chmod(serverPath, 0o755);
    await rm(runtimePath, { recursive: true, force: true });
    await rename(staging, runtimePath);
    serverPath = await findServer(runtimePath);
    if (!serverPath) throw new Error("llama-server was not found after runtime installation.");
  }

  onProgress({ stage: "Resolving pinned Qwen3-VL model files" });
  const modelInfoResponse = await fetch("https://huggingface.co/api/models/" + HF_REPOSITORY, {
    headers: { "User-Agent": DOWNLOAD_USER_AGENT },
    signal: AbortSignal.timeout(20_000),
  });
  if (!modelInfoResponse.ok) throw new Error("Could not read Qwen model metadata (HTTP " + modelInfoResponse.status + ").");
  const modelInfo = await modelInfoResponse.json() as HuggingFaceModelInfo;
  if (!modelInfo.sha || !/^[a-f0-9]{40}$/.test(modelInfo.sha)) throw new Error("Hugging Face did not return a valid model revision.");
  const treeResponse = await fetch("https://huggingface.co/api/models/" + HF_REPOSITORY + "/tree/" + modelInfo.sha + "?recursive=false&expand=true", {
    headers: { "User-Agent": DOWNLOAD_USER_AGENT },
    signal: AbortSignal.timeout(20_000),
  });
  if (!treeResponse.ok) throw new Error("Could not read Qwen model file metadata (HTTP " + treeResponse.status + ").");
  const files = await treeResponse.json();
  const parsed = parseHuggingFaceFiles({ sha: modelInfo.sha, files });
  const modelDirectory = join(directory, "models", "qwen3-vl-2b");
  await mkdir(modelDirectory, { recursive: true, mode: 0o700 });
  const modelPath = join(modelDirectory, MODEL_FILE);
  const mmprojPath = join(modelDirectory, MMPROJ_FILE);
  onProgress({ stage: "Downloading Qwen3-VL language model", total: parsed.model.size });
  await ensureVerifiedModelFile(
    "https://huggingface.co/" + HF_REPOSITORY + "/resolve/" + parsed.repositorySha + "/" + MODEL_FILE,
    modelPath,
    parsed.model.sha256,
    parsed.model.size,
    onProgress,
  );
  onProgress({ stage: "Downloading Qwen3-VL vision encoder", total: parsed.mmproj.size });
  await ensureVerifiedModelFile(
    "https://huggingface.co/" + HF_REPOSITORY + "/resolve/" + parsed.repositorySha + "/" + MMPROJ_FILE,
    mmprojPath,
    parsed.mmproj.sha256,
    parsed.mmproj.size,
    onProgress,
  );

  const manifest: LocalAiManifest = {
    version: 1,
    runtimeVersion: release.version,
    serverPath: serverPath as string,
    modelPath,
    mmprojPath,
    modelRepositorySha: parsed.repositorySha,
  };
  await writeManifest(env, manifest);
  onProgress({ stage: "Starting local model server" });
  await startLocalAiServer(env);
  onProgress({ stage: "Testing chat, tool-calling and vision support" });
  const tested = await testLocalModelCapabilities();
  const completed: LocalAiManifest = {
    ...manifest,
    modelId: tested.modelId,
    capabilities: tested.capabilities,
  };
  await writeManifest(env, completed);
  return { manifest: completed, modelId: tested.modelId, capabilities: tested.capabilities };
}

export async function startLocalAiServer(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const manifest = await readManifest(env);
  if (!manifest) throw new Error("Local AI is not installed. Run 'buddy local-ai setup' first.");
  if (!(await fileExists(manifest.serverPath)) || !(await fileExists(manifest.modelPath)) || !(await fileExists(manifest.mmprojPath))) {
    throw new Error("The local AI installation is incomplete. Run 'buddy local-ai setup' again.");
  }
  const pidPath = join(localAiDataDirectory(env), "server.pid.json");
  const pidFile = await readPidFile(pidPath);
  if (pidFile && isProcessAlive(pidFile.pid) && await isManagedProcess(pidFile)) {
    if (await waitForHealth(5_000)) return;
    throw new Error("The managed llama-server process exists but its health endpoint is not responding.");
  }
  if (await isLocalAiHealthy()) {
    throw new Error("Port 9931 is already serving an unmanaged local API. BUDDY will not replace or stop it.");
  }
  if (pidFile) await rm(pidPath, { force: true });

  const libraryDirectories = await collectLibraryDirectories(dirname(manifest.serverPath));
  const envWithLibraries = {
    ...env,
    LD_LIBRARY_PATH: [...libraryDirectories, env.LD_LIBRARY_PATH].filter(Boolean).join(":"),
  };
  const logPath = join(localAiDataDirectory(env), "llama-server.log");
  const logFd = openSync(logPath, "a", 0o600);
  const threadCount = Math.max(1, Math.min(4, cpus().length));
  let child: ChildProcess;
  let spawnError: Error | undefined;
  try {
    child = spawn(manifest.serverPath, [
      "--model", manifest.modelPath,
      "--mmproj", manifest.mmprojPath,
      "--host", "127.0.0.1",
      "--port", String(LOCAL_AI_PORT),
      "--ctx-size", "2048",
      "--n-gpu-layers", "0",
      "--no-mmproj-offload",
      "--jinja",
      "--threads", String(threadCount),
    ], {
      detached: true,
      stdio: ["ignore", logFd, logFd],
      env: envWithLibraries,
    });
    child.once("error", (error) => { spawnError = error; });
  } finally {
    closeSync(logFd);
  }
  if (!child.pid) throw new Error("llama-server did not start." + (spawnError ? " " + spawnError.message : ""));
  child.unref();
  const pidFileValue: LocalAiPidFile = {
    pid: child.pid,
    serverPath: manifest.serverPath,
    modelPath: manifest.modelPath,
    startedAt: new Date().toISOString(),
  };
  await writeFile(pidPath, JSON.stringify(pidFileValue, null, 2) + "\n", { mode: 0o600 });
  const started = await waitForChildHealth(child, 180_000);
  if (!started) {
    await stopLocalAiServer(env);
    const logTail = await readLogTail(logPath);
    throw new Error("llama-server did not become healthy within 180 seconds." + (logTail ? "\nLast server output:\n" + logTail : ""));
  }
}

export async function stopLocalAiServer(env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const pidPath = join(localAiDataDirectory(env), "server.pid.json");
  const pidFile = await readPidFile(pidPath);
  if (!pidFile) return false;
  if (!isProcessAlive(pidFile.pid)) {
    await rm(pidPath, { force: true });
    return false;
  }
  if (!(await isManagedProcess(pidFile))) {
    throw new Error("The PID file no longer points to BUDDY's llama-server process; refusing to terminate an unrelated process.");
  }
  process.kill(pidFile.pid, "SIGTERM");
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pidFile.pid)) {
      await rm(pidPath, { force: true });
      return true;
    }
    await delay(200);
  }
  throw new Error("llama-server did not stop after SIGTERM. Inspect " + join(localAiDataDirectory(env), "llama-server.log") + ".");
}

export async function removeLocalAi(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  await stopLocalAiServer(env);
  await rm(localAiDataDirectory(env), { recursive: true, force: true });
}

export async function installLocalAiProviderConfig(
  config: { version: 1; provider?: string; model?: string; providers?: Record<string, { baseUrl: string; label?: string; modelCapabilities?: Record<string, ModelCapability[]> }> },
  modelId: string,
  capabilities: ModelCapability[],
): Promise<typeof config> {
  if (!modelId.trim()) throw new Error("The local model did not return a model identifier.");
  return {
    ...config,
    provider: LOCAL_AI_PROVIDER_ID,
    model: modelId,
    providers: {
      ...(config.providers ?? {}),
      [LOCAL_AI_PROVIDER_ID]: {
        baseUrl: LOCAL_AI_BASE_URL,
        label: "BUDDY Local AI (Qwen3-VL 2B)",
        modelCapabilities: { [modelId]: [...capabilities] },
      },
    },
  };
}

export async function hasLocalAiSetupBeenOffered(env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  return fileExists(join(localAiDataDirectory(env), "first-run-offered"));
}

export async function markLocalAiSetupOffered(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const directory = localAiDataDirectory(env);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  await writeFile(join(directory, "first-run-offered"), new Date().toISOString() + "\n", { mode: 0o600 });
}

export async function readLocalAiManifest(env: NodeJS.ProcessEnv = process.env): Promise<LocalAiManifest | undefined> {
  return readManifest(env);
}

async function testLocalModelCapabilities(): Promise<{ modelId: string; capabilities: ModelCapability[] }> {
  const modelsResponse = await fetch(LOCAL_AI_BASE_URL + "/models", { signal: AbortSignal.timeout(10_000) });
  if (!modelsResponse.ok) throw new Error("The local model server is healthy but its model endpoint failed (HTTP " + modelsResponse.status + ").");
  const modelsPayload = await modelsResponse.json() as { data?: Array<{ id?: unknown }> };
  const modelId = typeof modelsPayload.data?.[0]?.id === "string" ? modelsPayload.data[0].id : "";
  if (!modelId) throw new Error("llama-server did not return a model identifier.");

  const capabilities: ModelCapability[] = [];
  const chat = await fetch(LOCAL_AI_BASE_URL + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: modelId, messages: [{ role: "user", content: "Reply with the single word READY." }], max_tokens: 16, temperature: 0 }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!chat.ok) throw new Error("Local chat capability test failed (HTTP " + chat.status + ").");
  const chatPayload = await chat.json() as { choices?: Array<{ message?: { content?: unknown } }> };
  if (typeof chatPayload.choices?.[0]?.message?.content !== "string") {
    throw new Error("The local model returned no text during the chat capability test.");
  }
  capabilities.push("chat");

  try {
    const tool = await fetch(LOCAL_AI_BASE_URL + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: modelId,
        messages: [{ role: "user", content: "Call the buddy_local_ai_probe function now." }],
        tools: [{
          type: "function",
          function: {
            name: "buddy_local_ai_probe",
            description: "Local capability verification function.",
            parameters: { type: "object", properties: { ready: { type: "boolean" } }, required: ["ready"], additionalProperties: false },
          },
        }],
        tool_choice: { type: "function", function: { name: "buddy_local_ai_probe" } },
        max_tokens: 64,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (tool.ok) {
      const toolPayload = await tool.json() as {
        choices?: Array<{
          message?: {
            tool_calls?: Array<{ function?: { name?: unknown; arguments?: unknown } }>;
          };
        }>;
      };
      const toolCall = toolPayload.choices?.[0]?.message?.tool_calls?.[0];
      if (toolCall?.function?.name === "buddy_local_ai_probe" && typeof toolCall.function.arguments === "string") {
        const argumentsValue: unknown = JSON.parse(toolCall.function.arguments);
        if (isRecord(argumentsValue) && argumentsValue.ready === true) capabilities.push("tool-calling");
      }
    }
  } catch {
    // A failed optional probe is deliberately not advertised as a capability.
  }

  try {
    const testImage = "iVBORw0KGgoAAAANSUhEUgAAACAAAAAQCAIAAAD4YuoOAAAAIklEQVR4nGP4z8BAEiJR+X9SlY9aMGrBqAWjFoxaMCAWAABQpv4QX+h4RQAAAABJRU5ErkJggg==";
    const vision = await fetch(LOCAL_AI_BASE_URL + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: modelId,
        messages: [{
          role: "user",
          content: [
            { type: "text", text: "The image has a red half and a blue half. What color is on the LEFT side? Reply with only RED or BLUE." },
            { type: "image_url", image_url: { url: "data:image/png;base64," + testImage } },
          ],
        }],
        max_tokens: 16,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (vision.ok) {
      const visionPayload = await vision.json() as { choices?: Array<{ message?: { content?: unknown } }> };
      const answer = visionPayload.choices?.[0]?.message?.content;
      if (typeof answer === "string" && /\bred\b/i.test(answer)) capabilities.push("vision");
    }
  } catch {
    // A failed optional probe is deliberately not advertised as a capability.
  }
  return { modelId, capabilities };
}

async function ensureVerifiedModelFile(
  url: string,
  destination: string,
  sha256: string,
  size: number,
  onProgress: (progress: LocalAiProgress) => void,
): Promise<void> {
  if (await fileExists(destination)) {
    const existing = await hashFile(destination);
    if (existing === sha256) return;
    await rm(destination, { force: true });
  }
  await downloadVerifiedFile(url, destination, sha256, size, onProgress);
}

async function downloadVerifiedFile(
  url: string,
  destination: string,
  expectedSha256: string,
  expectedSize: number,
  onProgress: (progress: LocalAiProgress) => void,
): Promise<void> {
  if (!url.startsWith("https://")) throw new Error("Refusing to download a local AI component over an insecure connection.");
  await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
  const partial = destination + ".part";
  await rm(partial, { force: true });
  const response = await fetch(url, {
    headers: { "User-Agent": DOWNLOAD_USER_AGENT },
    signal: AbortSignal.timeout(60 * 60 * 1000),
  });
  if (!response.ok || !response.body) throw new Error("Download failed (HTTP " + response.status + ") for " + destination + ".");
  const declaredLength = Number(response.headers.get("content-length") ?? expectedSize);
  if (Number.isFinite(declaredLength) && declaredLength > 0 && declaredLength !== expectedSize) {
    throw new Error("The download size does not match the published metadata.");
  }
  const hash = createHash("sha256");
  let downloaded = 0;
  let lastReported = 0;
  const transform = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      downloaded += chunk.length;
      if (downloaded > expectedSize) {
        callback(new Error("Download exceeded the published file size."));
        return;
      }
      hash.update(chunk);
      const percentage = Math.floor(downloaded / expectedSize * 100);
      if (percentage >= lastReported + 5 || downloaded === expectedSize) {
        lastReported = percentage;
        onProgress({ stage: "Downloading " + destination.split("/").pop(), downloaded, total: expectedSize });
      }
      callback(null, chunk);
    },
  });
  try {
    await pipeline(
      Readable.fromWeb(response.body as unknown as import("node:stream/web").ReadableStream<Uint8Array>),
      transform,
      createWriteStream(partial, { flags: "wx", mode: 0o600 }),
    );
    if (downloaded !== expectedSize) throw new Error("The download ended before the published file size was reached.");
    const actualSha256 = hash.digest("hex");
    if (actualSha256 !== expectedSha256) throw new Error("SHA-256 verification failed for " + destination + ".");
    await rename(partial, destination);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}

async function extractRuntimeArchive(archivePath: string, destination: string): Promise<void> {
  const listing = await execFileAsync("tar", ["-tzf", archivePath], { maxBuffer: 20 * 1024 * 1024 });
  validateArchiveEntries(listing.stdout.split("\n").filter(Boolean));
  await mkdir(destination, { recursive: true, mode: 0o700 });
  await execFileAsync("tar", ["-xzf", archivePath, "--no-same-owner", "--no-same-permissions", "-C", destination], {
    maxBuffer: 10 * 1024 * 1024,
  });
}

async function findServer(root: string): Promise<string | undefined> {
  if (!(await fileExists(root))) return undefined;
  const pending = [root];
  while (pending.length > 0) {
    const directory = pending.pop();
    if (!directory) continue;
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.name === "llama-server" && entry.isFile()) return path;
      if (entry.isDirectory()) pending.push(path);
    }
  }
  return undefined;
}

async function collectLibraryDirectories(root: string): Promise<string[]> {
  const directories: string[] = [];
  const pending = [root];
  while (pending.length > 0) {
    const directory = pending.pop();
    if (!directory) continue;
    directories.push(directory);
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.isDirectory()) pending.push(join(directory, entry.name));
    }
  }
  return directories;
}

async function readManifest(env: NodeJS.ProcessEnv): Promise<LocalAiManifest | undefined> {
  const path = join(localAiDataDirectory(env), "manifest.json");
  try {
    const parsed = JSON.parse(await readFile(path, "utf8")) as LocalAiManifest;
    if (parsed.version !== 1 || typeof parsed.serverPath !== "string" || typeof parsed.modelPath !== "string"
      || typeof parsed.mmprojPath !== "string" || typeof parsed.runtimeVersion !== "string"
      || typeof parsed.modelRepositorySha !== "string") return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

async function writeManifest(env: NodeJS.ProcessEnv, manifest: LocalAiManifest): Promise<void> {
  const directory = localAiDataDirectory(env);
  const path = join(directory, "manifest.json");
  const temporary = path + ".tmp";
  await writeFile(temporary, JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
  await chmod(temporary, 0o600);
  await rename(temporary, path);
}

async function readPidFile(path: string): Promise<LocalAiPidFile | undefined> {
  try {
    const value = JSON.parse(await readFile(path, "utf8")) as LocalAiPidFile;
    if (!Number.isSafeInteger(value.pid) || value.pid <= 1 || typeof value.serverPath !== "string" || typeof value.modelPath !== "string") return undefined;
    return value;
  } catch {
    return undefined;
  }
}

async function isManagedProcess(pidFile: LocalAiPidFile): Promise<boolean> {
  try {
    const commandLine = await readFile("/proc/" + pidFile.pid + "/cmdline", "utf8");
    return commandLine.includes(pidFile.serverPath) && commandLine.includes(pidFile.modelPath);
  } catch {
    return false;
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function isLocalAiHealthy(): Promise<boolean> {
  try {
    const response = await fetch("http://127.0.0.1:" + LOCAL_AI_PORT + "/health", { signal: AbortSignal.timeout(2_000) });
    return response.ok;
  } catch {
    return false;
  }
}

async function waitForChildHealth(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isLocalAiHealthy()) return true;
    if (child.exitCode !== null || child.signalCode !== null) return false;
    await delay(500);
  }
  return false;
}

async function waitForHealth(timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isLocalAiHealthy()) return true;
    await delay(500);
  }
  return false;
}

async function readLogTail(path: string): Promise<string> {
  try {
    const content = await readFile(path, "utf8");
    return content.slice(-4_000).trim();
  } catch {
    return "";
  }
}

async function hashFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatBytes(value: number): string {
  return value >= 1024 ** 3 ? (value / 1024 ** 3).toFixed(1) + " GB" : Math.round(value / 1024 ** 2) + " MB";
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
