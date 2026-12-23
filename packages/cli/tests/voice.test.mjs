import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, writeFile, readFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  handleVoiceIntent, readVoiceConfig, speak, transcribeFile,
  voiceStatus, wakeWordHeard, writeVoiceConfig,
} from "../dist/voice.js";

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), "buddy-voice-"));
  const server = createServer((req, res) => {
    if (req.url.endsWith("/audio/transcriptions")) {
      req.resume(); req.on("end", () => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ text: "Buddy, ajoute une tâche réviser l'algèbre" }));
      });
      return;
    }
    if (req.url.endsWith("/audio/speech")) {
      req.resume(); req.on("end", () => {
        res.writeHead(200, { "Content-Type": "audio/wav" });
        res.end(Buffer.from("RIFF-fake-wav-bytes"));
      });
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const configDir = join(dir, "config");
  await mkdir(configDir, { recursive: true });
  await writeFile(join(configDir, "config.json"), JSON.stringify({
    version: 1, provider: "test-provider", model: "model-a",
    providers: { 'test-provider': { baseUrl: `http://127.0.0.1:${server.address().port}/v1`, label: "Test" } },
  }));
  const env = { ...process.env, BUDDY_CONFIG_DIR: configDir, HOME: dir, BUDDY_API_KEY: "test-key", PATH: process.env.PATH };
  return { dir, env, close: () => new Promise((r) => server.close(r)) };
}

test("voice config defaults to French and persists changes", async () => {
  const { env, close } = await setup();
  try {
    assert.equal((await readVoiceConfig(env)).lang, "fr");
    await writeVoiceConfig({ lang: "fr", voice: "nova", speed: 1.2, wakeWord: "marco" }, env);
    const config = await readVoiceConfig(env);
    assert.equal(config.voice, "nova");
    assert.equal(config.wakeWord, "marco");
    assert.equal(wakeWordHeard("Marco, quel brief ?", "marco"), true);
    assert.equal(wakeWordHeard("bonjour", "marco"), false);
    const status = await voiceStatus(env);
    assert.match(status.stt, /whisper|provider/);
  } finally { await close(); }
});

test("transcribe and speak through the configured provider (BYOK)", async () => {
  const { dir, env, close } = await setup();
  try {
    const audio = join(dir, "in.wav");
    await writeFile(audio, Buffer.from("RIFF-input"));
    const text = await transcribeFile(audio, env);
    assert.match(text, /ajoute une tâche/);
    const out = join(dir, "out.wav");
    await speak("Bonjour, voici ton brief.", { out, play: false }, env);
    assert.match(await readFile(out, "utf8"), /RIFF/);
  } finally { await close(); }
});

test("voice intents execute locally: task, remember, recall, brief", async () => {
  const { env, close } = await setup();
  try {
    assert.match(await handleVoiceIntent("ajoute une tâche réviser l'algèbre", env), /Task added/);
    assert.match(await handleVoiceIntent("retiens que je me lève à 6h", env), /Remembered/);
    assert.match(await handleVoiceIntent("que sais-tu sur lever 6h", env), /6h/);
    assert.match(await handleVoiceIntent("donne-moi le brief", env), /BUDDY brief/);
    assert.equal(await handleVoiceIntent("explique la relativité", env), undefined);
  } finally { await close(); }
});
