import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "./config/paths.js";
import { resolveTarget } from "./resolve.js";
import { appendJournal, daemonStatus, formatStatus, generateBrief, readJournal, readTasks, writeTasks } from "./presence.js";
import { remember, searchMemories, formatMemory } from "./memory.js";
import { collectAnalyzeSnapshot, formatAnalyzeReport, proposalsForSnapshot } from "./analyze.js";

/**
 * Palier 3 — Voice.
 *
 * Talk to Buddy, hear Buddy answer. French first. Speech-to-text and
 * text-to-speech run on local engines when installed (whisper.cpp, piper,
 * espeak-ng) or on the user's configured OpenAI-compatible provider
 * (BYOK). No local model is ever downloaded without explicit consent:
 * local engines are only used when already present.
 */

export interface VoiceConfig {
  lang: string;
  voice: string;
  speed: number;
  wakeWord: string;
}

const DEFAULTS: VoiceConfig = { lang: "fr", voice: "alloy", speed: 1, wakeWord: "buddy" };

export function voiceConfigPath(env = process.env): string {
  return join(configDir(env), "voice.json");
}

export async function readVoiceConfig(env = process.env): Promise<VoiceConfig> {
  try {
    return { ...DEFAULTS, ...(JSON.parse(await readFile(voiceConfigPath(env), "utf8")) as Partial<VoiceConfig>) };
  } catch {
    return { ...DEFAULTS };
  }
}

export async function writeVoiceConfig(config: VoiceConfig, env = process.env): Promise<void> {
  await mkdir(configDir(env), { recursive: true });
  await writeFile(voiceConfigPath(env), JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
}

function which(command: string): boolean {
  return spawnSync("sh", ["-c", `command -v ${command}`], { encoding: "utf8" }).status === 0;
}

export interface VoiceStatus {
  config: VoiceConfig;
  microphone: string;
  stt: string;
  tts: string;
  player: string;
}

export async function voiceStatus(env = process.env): Promise<VoiceStatus> {
  const config = await readVoiceConfig(env);
  return {
    config,
    microphone: which("arecord") ? "arecord" : which("ffmpeg") ? "ffmpeg" : "none (use --file)",
    stt: which("whisper-cli") || which("whisper")
      ? "local whisper"
      : "provider /audio/transcriptions (BYOK)",
    tts: which("piper") ? "local piper" : which("espeak-ng") || which("espeak")
      ? "local espeak" : which("spd-say") ? "local spd-say" : "provider /audio/speech (BYOK)",
    player: which("aplay") ? "aplay" : which("paplay") ? "paplay" : which("ffplay") ? "ffplay" : "none (file only)",
  };
}

export function formatVoiceStatus(status: VoiceStatus): string {
  return [
    `Voice: lang=${status.config.lang} voice=${status.config.voice} speed=${status.config.speed} wake="${status.config.wakeWord}"`,
    `Microphone: ${status.microphone}`,
    `Speech-to-text: ${status.stt}`,
    `Text-to-speech: ${status.tts}`,
    `Player: ${status.player}`,
    "Local voice models are never downloaded without your explicit consent.",
  ].join("\n");
}

async function providerAudio(env: NodeJS.ProcessEnv): Promise<{ baseUrl: string; key?: string }> {
  const target = await resolveTarget({ env });
  return {
    baseUrl: target.provider.baseUrl.replace(/\/$/, ""),
    ...(target.credential.key ? { key: target.credential.key } : {}),
  };
}

export async function transcribeFile(path: string, env = process.env): Promise<string> {
  const config = await readVoiceConfig(env);
  const whisper = which("whisper-cli") ? "whisper-cli" : which("whisper") ? "whisper" : undefined;
  const model = env.BUDDY_WHISPER_MODEL;
  if (whisper && model && existsSync(model)) {
    const r = spawnSync(whisper, ["-m", model, "-f", path, "-l", config.lang, "-nt"], {
      encoding: "utf8", timeout: 120_000,
    });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
    throw new Error(`Local whisper failed: ${(r.stderr || r.stdout).trim().split("\n")[0]}`);
  }
  const { baseUrl, key } = await providerAudio(env);
  const audio = await readFile(path);
  const form = new FormData();
  form.append("file", new Blob([audio], { type: "audio/wav" }), "audio.wav");
  form.append("model", env.BUDDY_STT_MODEL ?? "whisper-1");
  form.append("language", config.lang);
  const response = await fetch(`${baseUrl}/audio/transcriptions`, {
    method: "POST",
    headers: key ? { Authorization: `Bearer ${key}` } : {},
    body: form,
  });
  if (!response.ok) throw new Error(`Transcription failed: HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
  const data = (await response.json()) as { text?: string };
  if (!data.text) throw new Error("Transcription returned no text.");
  return data.text.trim();
}

export async function synthesizeToFile(text: string, outPath: string, env = process.env): Promise<string> {
  const config = await readVoiceConfig(env);
  await mkdir(join(outPath, ".."), { recursive: true });
  if (which("espeak-ng") || which("espeak")) {
    const cmd = which("espeak-ng") ? "espeak-ng" : "espeak";
    const r = spawnSync(cmd, ["-v", config.lang, "-s", String(Math.round(175 * config.speed)), "-w", outPath, text], {
      encoding: "utf8", timeout: 60_000,
    });
    if (r.status === 0) return outPath;
    throw new Error(`Local TTS failed: ${(r.stderr || "").trim().split("\n")[0]}`);
  }
  if (which("piper") && env.BUDDY_PIPER_MODEL && existsSync(env.BUDDY_PIPER_MODEL)) {
    const r = spawnSync("piper", ["--model", env.BUDDY_PIPER_MODEL, "--output_file", outPath], {
      input: text, encoding: "utf8", timeout: 60_000,
    });
    if (r.status === 0) return outPath;
    throw new Error(`Local piper failed: ${(r.stderr || "").trim().split("\n")[0]}`);
  }
  const { baseUrl, key } = await providerAudio(env);
  const response = await fetch(`${baseUrl}/audio/speech`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({
      model: env.BUDDY_TTS_MODEL ?? "gpt-4o-mini-tts",
      voice: config.voice,
      input: text,
      speed: config.speed,
      response_format: "wav",
    }),
  });
  if (!response.ok) throw new Error(`Speech synthesis failed: HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
  await writeFile(outPath, Buffer.from(await response.arrayBuffer()));
  return outPath;
}

function playerPidPath(env = process.env): string {
  return join(configDir(env), "voice-player.pid");
}

export async function playFile(path: string, env = process.env): Promise<ChildProcess | undefined> {
  const player = which("aplay") ? "aplay" : which("paplay") ? "paplay" : which("ffplay") ? "ffplay" : undefined;
  if (!player) return undefined;
  const args = player === "ffplay" ? ["-nodisp", "-autoexit", "-loglevel", "quiet", path] : [path];
  const child = spawn(player, args, { stdio: "ignore" });
  if (child.pid) {
    await mkdir(configDir(env), { recursive: true });
    await writeFile(playerPidPath(env), String(child.pid) + "\n");
  }
  return child;
}

/** Interrupt Buddy while speaking. */
export async function stopSpeaking(env = process.env): Promise<boolean> {
  try {
    const pid = Number((await readFile(playerPidPath(env), "utf8")).trim());
    process.kill(pid, "SIGTERM");
    await rm(playerPidPath(env), { force: true });
    await appendJournal({ action: "voice stop", result: `interrupted player pid ${pid}` }, env);
    return true;
  } catch {
    return false;
  }
}

export async function speak(
  text: string,
  options: { out?: string; play?: boolean } = {},
  env = process.env,
): Promise<string> {
  const out = options.out ?? join(configDir(env), "voice", `speech-${Date.now()}.wav`);
  await synthesizeToFile(text, out, env);
  await appendJournal({ action: "voice speak", result: text.slice(0, 80), proof: out }, env);
  if (options.play !== false) {
    const child = await playFile(out, env);
    if (child) await new Promise((resolve) => child.once("exit", resolve));
  }
  return out;
}

export async function recordAudio(seconds: number, outPath: string, env = process.env): Promise<string> {
  await mkdir(join(outPath, ".."), { recursive: true });
  process.stderr.write(`● Listening for ${seconds}s… speak now (microphone is ON)\n`);
  let r;
  if (which("arecord")) {
    r = spawnSync("arecord", ["-q", "-d", String(seconds), "-f", "cd", "-t", "wav", outPath], {
      encoding: "utf8", timeout: (seconds + 10) * 1000,
    });
  } else if (which("ffmpeg")) {
    r = spawnSync("ffmpeg", ["-y", "-f", "pulse", "-i", "default", "-t", String(seconds), outPath], {
      encoding: "utf8", timeout: (seconds + 10) * 1000,
    });
  } else {
    throw new Error("No microphone recorder found (arecord/ffmpeg). Use 'buddy listen --file audio.wav'.");
  }
  process.stderr.write("○ Microphone off.\n");
  if (r.status !== 0) throw new Error(`Recording failed: ${(r.stderr || "").trim().split("\n").slice(-1)[0]}`);
  return outPath;
}

export function wakeWordHeard(transcript: string, wakeWord: string): boolean {
  return transcript.toLocaleLowerCase().includes(wakeWord.toLocaleLowerCase());
}

/** Local intents Buddy can execute and report by voice, no model needed. */
export async function handleVoiceIntent(text: string, env = process.env): Promise<string | undefined> {
  const lower = text.toLocaleLowerCase();
  if (/\b(brief|résumé du matin|resume du matin)\b/.test(lower)) return generateBrief(env);
  if (/\b(status|état|etat)\b/.test(lower) && /\b(daemon|buddy|service)\b/.test(lower)) {
    return formatStatus(await daemonStatus(env));
  }
  if (/\b(analyze|analyse|état du pc|etat du pc)\b/.test(lower)) {
    const snapshot = await collectAnalyzeSnapshot(env);
    return formatAnalyzeReport(snapshot, proposalsForSnapshot(snapshot));
  }
  const task = text.match(/(?:ajoute|add)(?: une)? (?:tâche|tache|task)\s*[:\-]?\s*(.+)/i);
  if (task?.[1]) {
    const tasks = await readTasks(env);
    const id = `t${Date.now().toString(36)}`;
    tasks.push({ id, title: task[1].trim(), done: false, createdAt: new Date().toISOString() });
    await writeTasks(tasks, env);
    await appendJournal({ action: "voice task add", result: task[1].trim(), proof: id }, env);
    return `Task added: ${task[1].trim()}`;
  }
  const rememberMatch = text.match(/(?:retiens que|souviens-toi que|remember that)\s+(.+)/i);
  if (rememberMatch?.[1]) {
    const record = await remember(rememberMatch[1], "fact", "voice", env);
    return `Remembered: ${record.content}`;
  }
  const recall = text.match(/(?:que sais-tu|what do you know)(?: sur| about)?\s+(.+)/i);
  if (recall?.[1]) {
    const hits = await searchMemories(recall[1], 3, env);
    return hits.length > 0 ? hits.map(formatMemory).join("\n") : "I have nothing in memory about that.";
  }
  if (/\b(journal|activité|activite)\b/.test(lower)) {
    const entries = await readJournal(5, env);
    return entries.length > 0
      ? entries.map((e) => `${e.at} ${e.action}: ${e.result}`).join("\n")
      : "Journal is empty.";
  }
  if (/\b(heure|time)\b/.test(lower)) return `It is ${new Date().toLocaleTimeString()}.`;
  return undefined;
}
