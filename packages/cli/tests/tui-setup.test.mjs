import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, rm, writeFile, chmod } from "node:fs/promises";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { KeyReader } from "../dist/tui/keys.js";
import { handleCommand } from "../dist/tui/commands.js";
import { readConfig, writeConfig } from "../dist/config/store.js";

const MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";

function makeIo(input, output) {
  const keys = new KeyReader(input);
  return {
    input,
    output: { write: (value) => { output.value += value; }, columns: 80 },
    styler: { accent: (v) => String(v), mineral: (v) => String(v), muted: (v) => String(v), danger: (v) => String(v), forest: (v) => String(v) },
    interactive: true,
    keys,
    get lines() { return { readLine: async () => "" }; },
  };
}

async function makeFakeX11Env() {
  const bin = await mkdtemp(join(tmpdir(), "buddy-x11-bin-"));
  for (const name of ["xdotool", "wmctrl", "scrot", "yad"]) {
    await writeFile(join(bin, name), "#!/bin/sh\n");
    await chmod(join(bin, name), 0o755);
  }
  const configDir = await mkdtemp(join(tmpdir(), "buddy-config-"));
  return {
    env: {
      ...process.env,
      BUDDY_CONFIG_DIR: configDir,
      DISPLAY: ":99",
      PATH: bin + ":" + process.env.PATH,
    },
    configDir,
    bin,
  };
}

test("/setup declares capabilities for the exact model and persists them", async () => {
  const MODEL = "nvidia/some-other-model";
  const { env, configDir } = await makeFakeX11Env();
  const output = { value: "" };
  const rawInput = new EventEmitter();
  const io = makeIo(rawInput, output);
  const state = {
    config: {
      version: 1,
      provider: "nvidia",
      model: MODEL,
      providers: { nvidia: { baseUrl: "https://integrate.api.nvidia.com/v1" } },
    },
    auth: { version: 1, accounts: {} },
    providerId: "nvidia",
    model: MODEL,
    messages: [],
    editor: { buffer: "", cursor: 0 },
  };
  const context = { state, io, env, persist: async () => { await writeConfig(state.config, env); } };

  // Flow: declare capabilities y/y, consent y, then keep the autonomous libre default.
  rawInput.emit("data", "y\ny\ny\n\n");
  await handleCommand("/setup", context);

  const config = await readConfig(env);
  assert.deepEqual(config.providers.nvidia.modelCapabilities[MODEL], ["chat", "tool-calling", "vision"]);
  assert.equal(config.computer.consent.status, "granted");
  assert.equal(config.computer.mode, "libre");
  assert.match(output.value, /tool-calling.*vision/);
  assert.match(output.value, /Autorisation enregistrée/);
  await rm(configDir, { recursive: true, force: true });
  io.keys.close();
});

test("/setup records a denied consent without capabilities changes", async () => {
  const { env, configDir } = await makeFakeX11Env();
  const output = { value: "" };
  const rawInput = new EventEmitter();
  const io = makeIo(rawInput, output);
  const state = {
    config: {
      version: 1,
      provider: "nvidia",
      model: MODEL,
      providers: { nvidia: { baseUrl: "https://integrate.api.nvidia.com/v1" } },
    },
    auth: { version: 1, accounts: {} },
    providerId: "nvidia",
    model: MODEL,
    messages: [],
    editor: { buffer: "", cursor: 0 },
  };
  const context = { state, io, env, persist: async () => { await writeConfig(state.config, env); } };

  // decline both capabilities, then decline consent (third prompt)
  rawInput.emit("data", "n\nn\nn\n");
  await handleCommand("/setup", context);

  const config = await readConfig(env);
  assert.equal(config.providers.nvidia.modelCapabilities, undefined);
  assert.equal(config.computer.consent.status, "denied");
  assert.match(output.value, /Contrôle de l'ordinateur désactivé/);
  await rm(configDir, { recursive: true, force: true });
  io.keys.close();
});

test("/setup never accepts vision for text-only Nemotron Lightning and removes stale declaration", async () => {
  const { env, configDir } = await makeFakeX11Env();
  const output = { value: "" };
  const rawInput = new EventEmitter();
  const io = makeIo(rawInput, output);
  const lightning = "nvidia/nemotron-3.5-lightning-30b-a3b";
  const state = {
    config: {
      version: 1,
      provider: "nvidia",
      model: lightning,
      providers: {
        nvidia: {
          baseUrl: "https://integrate.api.nvidia.com/v1",
          modelCapabilities: { [lightning]: ["chat", "tool-calling", "vision"] },
        },
      },
      computer: {
        mode: "libre",
        consent: {
          status: "granted",
          decidedAt: "2026-12-17T00:00:00.000Z",
          version: 1,
          scope: "x11-local",
        },
      },
    },
    auth: { version: 1, accounts: {} },
    providerId: "nvidia",
    model: lightning,
    messages: [],
    editor: { buffer: "", cursor: 0 },
  };
  const context = { state, io, env, persist: async () => { await writeConfig(state.config, env); } };

  // Only the final mode prompt is answered (blank keeps libre). No vision prompt is offered.
  rawInput.emit("data", "\n");
  await handleCommand("/setup", context);

  const config = await readConfig(env);
  assert.deepEqual(config.providers.nvidia.modelCapabilities[lightning], ["chat", "tool-calling"]);
  assert.doesNotMatch(output.value, /Ce modèle peut-il voir ton écran/);
  assert.match(output.value, /text-only/);
  await rm(configDir, { recursive: true, force: true });
  io.keys.close();
});

test("/setup on non-interactive io does not prompt", async () => {
  const { env, configDir } = await makeFakeX11Env();
  const output = { value: "" };
  const io = {
    input: new EventEmitter(),
    output: { write: (value) => { output.value += value; }, columns: 80 },
    styler: { accent: (v) => String(v), mineral: (v) => String(v), muted: (v) => String(v), danger: (v) => String(v), forest: (v) => String(v) },
    interactive: false,
    get lines() { return { readLine: async () => "" }; },
  };
  const state = {
    config: { version: 1, provider: "nvidia", model: MODEL, providers: { nvidia: { baseUrl: "https://integrate.api.nvidia.com/v1" } } },
    auth: { version: 1, accounts: {} },
    providerId: "nvidia",
    model: MODEL,
    messages: [],
    editor: { buffer: "", cursor: 0 },
  };
  const context = { state, io, env, persist: async () => { await writeConfig(state.config, env); } };
  await handleCommand("/setup", context);
  const config = await readConfig(env);
  assert.equal(config.providers, undefined);
  await rm(configDir, { recursive: true, force: true });
});

test("/computer revoke persists denial, halts the session and blocks /resume", async () => {
  const { env, configDir } = await makeFakeX11Env();
  const output = { value: "" };
  const io = makeIo(new EventEmitter(), output);
  const state = {
    config: {
      version: 1, provider: "nvidia", model: MODEL,
      providers: { nvidia: { baseUrl: "https://integrate.api.nvidia.com/v1" } },
      computer: { mode: "libre", consent: { status: "granted", decidedAt: "2026-01-01T00:00:00.000Z", version: 1, scope: "x11-local" } },
    },
    auth: { version: 1, accounts: {} }, providerId: "nvidia", model: MODEL,
    messages: [], editor: { buffer: "", cursor: 0 },
  };
  let halted = 0; let resumed = 0;
  const context = {
    state, io, env,
    persist: async () => { await writeConfig(state.config, env); },
    computer: { mode: "libre", halt: () => { halted += 1; }, resume: () => { resumed += 1; } },
  };
  await handleCommand("/computer revoke", context);
  assert.equal((await readConfig(env)).computer.consent.status, "denied");
  assert.equal(halted, 1);
  assert.match(output.value, /Consentement révoqué/);
  await handleCommand("/resume", context);
  assert.equal(resumed, 0, "resume must not undo a revocation");
  await rm(configDir, { recursive: true, force: true });
  io.keys.close();
});
