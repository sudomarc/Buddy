import { OpenAICompatibleProvider, type ComputerController, type CredentialVaultService, type ModelCapability } from "@buddy/core";
import { resolveProviderDefinition, listProviders } from "../config/active.js";
import type { ProviderDefinition } from "../config/catalog.js";
import { fingerprint, resolveCredential } from "../config/credentials.js";
import type { Styler } from "./ansi.js";
import { KeyReader, LineReader, type RawInput } from "./keys.js";
import { selectOne, type PickerItem } from "./picker.js";
import { promptText, readSecret } from "./prompt.js";
import type { TuiState } from "./state.js";
import { COMPUTER_MODES, DEFAULT_COMPUTER_MODE, isComputerMode, type ComputerMode } from "../computer/mode.js";
import type { ComputerInputAuditMetadata, GlobalStop } from "../computer/guard.js";
import { ComputerActionLog, computerLogPath } from "../computer/guard.js";
import { applyComputerConsentDecision, isComputerConsentGranted } from "../computer/consent.js";
import { detectX11ComputerHost, isWaylandSession } from "../computer/detect.js";
import { getComputerModelSupport, type ComputerModelSupport } from "../computer/model.js";
import { applyModelCapabilities, mergeDeclaredCapabilities } from "../config/capabilities.js";
import { detectLocalAiHardware, getLocalAiStatus, hasLocalAiSetupBeenOffered, installAndStartLocalAi, installLocalAiProviderConfig, markLocalAiSetupOffered, startLocalAiServer, stopLocalAiServer } from "../local-ai.js";

export interface TerminalIo {
  input: RawInput;
  output: NodeJS.WriteStream;
  styler: Styler;
  /** True when the input is a terminal that can deliver key presses. */
  interactive: boolean;
  /** Shared key reader; present when the input is a terminal. */
  keys?: KeyReader;
  /** Reads whole lines when the input is not a terminal. */
  lines: LineReader;
}

export interface CommandContext {
  state: TuiState;
  io: TerminalIo;
  env: NodeJS.ProcessEnv;
  /** Writes non-secret configuration to disk. */
  persist: () => Promise<void>;
  /** Native OS keyring; absent when no secure backend is available. */
  credentialVault?: CredentialVaultService;
  /** Computer control handle; absent when no native desktop controller is available. */
  computer?: ComputerSession;
}

/** Runtime handle shared by the agent loop and the /stop and /computer commands. */
export interface ComputerSession {
  mode: ComputerMode;
  /** Guarded native controller passed to the agent; every action is checked and logged. */
  controller: ComputerController;
  /** Latched emergency stop: refuses and aborts computer actions until resumed. */
  stop: GlobalStop;
  /** Halts native work and latches the stop. */
  halt(reason: string): void;
  /** Clears the stop latch and re-enables native control. */
  resume(): void;
  /** Records a user approval decision for a computer tool call. Arguments are redacted. */
  audit(entry: {
    tool: string;
    args: Record<string, unknown>;
    decision: "approved" | "denied";
    audit?: ComputerInputAuditMetadata;
  }): Promise<void>;
}

export const COMMAND_HELP: Array<{ command: string; description: string }> = [
  { command: "/connect", description: "Choose a provider and store its API key" },
  { command: "/providers", description: "List the providers you can use" },
  { command: "/models", description: "Choose a model from the active provider" },
  { command: "/model <id>", description: "Set the model directly" },
  { command: "/provider <id>", description: "Switch to another provider" },
  { command: "/key", description: "Show which credential is active (never the key itself)" },
  { command: "/session", description: "Show the session details" },
  { command: "/clear", description: "Clear the conversation" },
  { command: "/setup", description: "Configure model capabilities, computer consent and mode interactively" },
  { command: "/local-ai [setup|status|start|stop]", description: "Install and manage the local llama.cpp model" },
  { command: "/computer [mode|revoke]", description: "Show or set computer control mode (libre, demande, observation), or revoke consent" },
  { command: "/stop", description: "Emergency stop: halt computer control and the running turn" },
  { command: "/resume", description: "Re-enable computer control after /stop" },
  { command: "Ctrl+K", description: "Emergency stop shortcut (same as /stop)" },
  { command: "/help", description: "Show this list" },
  { command: "/quit", description: "Leave BUDDY" },
];

/**
 * Runs one slash command.
 *
 * Returns `exit` when the session should end.
 */
export async function handleCommand(line: string, context: CommandContext): Promise<"continue" | "exit"> {
  const trimmed = line.trim();
  const separator = trimmed.indexOf(" ");
  const name = (separator === -1 ? trimmed : trimmed.slice(0, separator)).toLowerCase();
  const argument = separator === -1 ? "" : trimmed.slice(separator + 1).trim();

  switch (name) {
    case "/help":
      printHelp(context);
      return "continue";
    case "/connect":
      await connectProvider(context, argument);
      return "continue";
    case "/providers":
      printProviders(context);
      return "continue";
    case "/models":
      await chooseModel(context);
      return "continue";
    case "/model":
      await setModel(context, argument);
      return "continue";
    case "/provider":
      await switchProvider(context, argument);
      return "continue";
    case "/key":
      printCredential(context);
      return "continue";
    case "/session":
      printSession(context);
      return "continue";
    case "/clear":
      context.state.messages = [];
      context.io.output.write(`${context.io.styler.muted("Conversation cleared.")}\n`);
      return "continue";
    case "/setup":
      await runSetup(context);
      return "continue";
    case "/local-ai":
      await runLocalAiCommand(context, argument);
      return "continue";
    case "/computer":
      await setComputerMode(context, argument);
      return "continue";
    case "/stop":
      stopComputer(context);
      return "continue";
    case "/resume":
      resumeComputer(context);
      return "continue";
    case "/quit":
    case "/exit":
      return "exit";
    default:
      context.io.output.write(`${context.io.styler.danger(`Unknown command '${name}'.`)} Try /help.\n`);
      return "continue";
  }
}

function printHelp(context: CommandContext): void {
  const { io } = context;
  io.output.write(`${io.styler.forest("Commands")}\n`);
  for (const entry of COMMAND_HELP) {
    io.output.write(`  ${io.styler.accent(entry.command.padEnd(16))} ${io.styler.muted(entry.description)}\n`);
  }
}

function printProviders(context: CommandContext): void {
  const { io, state } = context;
  io.output.write(`${io.styler.forest("Providers")}\n`);
  for (const provider of listProviders(state.config)) {
    const connected = state.auth.accounts[provider.id] !== undefined
      || provider.env.some((name) => (context.env[name] ?? "").trim().length > 0);
    const marks = [
      provider.id === state.providerId ? io.styler.accent("active") : "",
      connected ? io.styler.mineral("key") : io.styler.muted("no key"),
    ].filter((mark) => mark.length > 0);
    io.output.write(
      `  ${io.styler.accent(provider.id.padEnd(12))} ${provider.label.padEnd(20)} `
      + `${io.styler.muted(provider.baseUrl || "no endpoint configured")} ${marks.join(" ")}\n`,
    );
  }
}

function printCredential(context: CommandContext): void {
  const { io, state, env } = context;
  const provider = state.providerId ? resolveProviderDefinition(state.config, state.providerId) : undefined;
  if (!provider) {
    io.output.write(`${io.styler.muted("No provider is selected. Run /connect first.")}\n`);
    return;
  }
  const credential = resolveCredential(provider, state.auth, env);
  if (credential.source === "none") {
    io.output.write(`${io.styler.danger("No credential")} for ${io.styler.accent(provider.id)}. Run /connect.\n`);
    return;
  }
  const origin = credential.source === "account"
    ? `saved account${credential.savedAt ? ` (updated ${credential.savedAt.slice(0, 10)})` : ""}`
    : `environment variable ${credential.envName ?? ""}`;
  io.output.write(
    `${io.styler.forest("Credential")} ${io.styler.accent(provider.id)} — ${origin}\n`
    + `${io.styler.muted(`sha256:${credential.fingerprint ?? ""} · the key itself is never shown`)}\n`,
  );
}

function printSession(context: CommandContext): void {
  const { io, state } = context;
  const turns = state.messages.filter((message) => message.role === "user").length;
  io.output.write(
    `${io.styler.forest("Session")}\n`
    + `  provider  ${io.styler.accent(state.providerId ?? "none")}\n`
    + `  model     ${io.styler.accent(state.model ?? "none")}\n`
    + `  messages  ${state.messages.length} (${turns} turn${turns === 1 ? "" : "s"})\n`,
  );
}

async function connectProvider(context: CommandContext, argument = ""): Promise<void> {
  const { io, state } = context;
  let chosenId: string | undefined = argument || undefined;
  if (!chosenId) {
    const providers = listProviders(state.config);
    const items: PickerItem[] = providers.map((provider) => ({
      value: provider.id,
      label: provider.label,
      detail: provider.baseUrl || provider.note,
      ...(provider.id === state.providerId ? { current: true } : {}),
    }));
    chosenId = await selectOne("Connect a provider", items, io);
    if (!chosenId) return;
  }

  let provider = resolveProviderDefinition(state.config, chosenId);
  if (!provider) {
    io.output.write(`${io.styler.danger(`Unknown provider '${chosenId}'.`)}\n`);
    return;
  }

  if (provider.baseUrl.length === 0) {
    const baseUrl = await promptText("Base URL (https://host/v1):", io);
    if (!baseUrl) {
      io.output.write(`${io.styler.danger("A base URL is required.")}\n`);
      return;
    }
    const problem = validateBaseUrl(baseUrl);
    if (problem) {
      io.output.write(`${io.styler.danger(problem)}\n`);
      return;
    }
    state.config.providers = {
      ...(state.config.providers ?? {}),
      [provider.id]: { baseUrl },
    };
    provider = resolveProviderDefinition(state.config, provider.id) ?? provider;
    await context.persist();
    io.output.write(`${io.styler.muted(`Endpoint saved for ${provider.id}.`)}\n`);
  }

  if (!context.credentialVault && provider.requiresKey) {
    io.output.write(`${io.styler.danger("Secure OS keyring unavailable. No credential was stored.")} Set the provider environment variable or unlock a supported keyring.\n`);
    return;
  }

  const key = await readSecret(
    provider.requiresKey
      ? `${provider.label} API key:`
      : `${provider.label} API key (optional, Enter to skip):`,
    io,
  );
  if (key === undefined) return;

  if (key.length === 0) {
    if (provider.requiresKey) {
      io.output.write(`${io.styler.danger("This provider needs a key. Nothing was changed.")}\n`);
      return;
    }
  } else {
    if (!context.credentialVault) {
      io.output.write(`${io.styler.danger("Secure OS keyring unavailable. No credential was stored.")}\n`);
      return;
    }
    const now = new Date().toISOString();
    const previous = state.auth.accounts[provider.id];
    try {
      await context.credentialVault.storeCredential({
        id: provider.id,
        label: provider.label,
        secret: key,
        metadata: { provider: provider.id },
        createdAt: previous?.createdAt ?? now,
        updatedAt: now,
      });
      const saved = await context.credentialVault.getCredential(provider.id);
      if (!saved || saved.secret !== key) {
        throw new Error("OS keyring read-back verification failed.");
      }
      state.auth.accounts = {
        ...state.auth.accounts,
        [provider.id]: {
          providerId: provider.id,
          label: provider.label,
          type: "api-key",
          key: saved.secret,
          createdAt: saved.createdAt,
          updatedAt: saved.updatedAt,
        },
      };
    } catch {
      io.output.write(`${io.styler.danger("The OS keyring could not save and verify this credential. No plaintext fallback was used.")}\n`);
      return;
    }
    io.output.write(
      `${io.styler.mineral(`Saved credential for ${provider.label} in the OS keyring.`)} `
      + `${io.styler.muted(`sha256:${fingerprint(key)}`)}\n`,
    );
  }

  state.providerId = provider.id;
  state.config.provider = provider.id;
  if (provider.defaultModel) {
    state.model = provider.defaultModel;
    state.config.model = provider.defaultModel;
  } else if (state.model) {
    state.config.model = state.model;
  }
  await context.persist();
  io.output.write(`${io.styler.accent(`Provider set to ${provider.id}.`)}\n`);

  await chooseModel(context);
}

async function chooseModel(context: CommandContext): Promise<void> {
  const { io, state, env } = context;
  const provider = state.providerId ? resolveProviderDefinition(state.config, state.providerId) : undefined;
  if (!provider) {
    io.output.write(`${io.styler.danger("No provider is selected. Run /connect first.")}\n`);
    return;
  }
  if (provider.baseUrl.length === 0) {
    io.output.write(`${io.styler.danger(`No endpoint is configured for ${provider.id}.`)}\n`);
    return;
  }

  const credential = resolveCredential(provider, state.auth, env);
  if (provider.requiresKey && credential.source === "none") {
    io.output.write(`${io.styler.danger(`No credential for ${provider.id}. Run /connect first.`)}\n`);
    return;
  }

  let models: string[];
  try {
    const client = new OpenAICompatibleProvider({
      baseUrl: provider.baseUrl,
      providerId: provider.id,
      ...(credential.key === undefined ? {} : { apiKey: credential.key }),
    });
    models = (await client.listModels()).map((model) => model.id);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    io.output.write(`${io.styler.danger(`Could not list models: ${detail}`)}\n`);
    io.output.write(`${io.styler.muted("Set one manually with /model <id>.")}\n`);
    return;
  }

  if (models.length === 0) {
    io.output.write(`${io.styler.muted("The provider returned no models. Set one with /model <id>.")}\n`);
    return;
  }

  const items: PickerItem[] = models.map((id) => {
    const support = getComputerModelSupport(provider, id);
    const ready = support.ok
      ? io.styler.mineral("contrôle PC: oui")
      : io.styler.muted("contrôle PC: non");
    return {
      value: id,
      label: id,
      detail: ready,
      ...(id === state.model ? { current: true } : {}),
    };
  });
  const chosen = await selectOne(`Models — ${provider.label}`, items, io);
  if (!chosen) return;

  state.model = chosen;
  state.config.model = chosen;
  await context.persist();
  io.output.write(`${io.styler.accent(`Model set to ${chosen}.`)}\n`);
  await offerCapabilitySetup(context, provider, chosen);
}

async function setModel(context: CommandContext, argument: string): Promise<void> {
  const { io, state } = context;
  if (argument.length === 0) {
    io.output.write(`${io.styler.muted("Usage: /model <model-id>")}\n`);
    return;
  }
  state.model = argument;
  state.config.model = argument;
  await context.persist();
  io.output.write(`${io.styler.accent(`Model set to ${argument}.`)}\n`);
  const provider = state.providerId ? resolveProviderDefinition(state.config, state.providerId) : undefined;
  if (provider) await offerCapabilitySetup(context, provider, argument);
}

function isYes(value: string | undefined): boolean {
  if (value === undefined) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "y" || normalized === "yes" || normalized === "oui";
}

async function declareCapabilities(
  context: CommandContext,
  provider: ProviderDefinition,
  modelId: string,
  support: ComputerModelSupport,
): Promise<boolean> {
  const { io, state } = context;
  let canAct = support.declared.includes("tool-calling");
  const visionBlocked = support.unsupported.includes("vision");
  let canSee = support.declared.includes("vision") && !visionBlocked;
  const shouldRemoveUnsupportedVision = visionBlocked && support.declared.includes("vision");

  io.output.write(`${io.styler.forest(`Pour contrôler ton ordinateur, BUDDY a besoin de savoir deux choses sur ce modèle (${modelId}):`)}\n`);
  if (visionBlocked && support.limitation) {
    io.output.write(`${io.styler.danger(support.limitation)}\n`);
  }

  if (!canAct) {
    const answer = await promptText(`Ce modèle peut-il exécuter des actions sur ton ordinateur (ouvrir des programmes, cliquer, écrire du texte) ? [y/N]`, io);
    if (answer === undefined) {
      io.output.write(`${io.styler.muted("Annulé.")}\n`);
      return false;
    }
    canAct = isYes(answer);
  }
  if (!canSee && !visionBlocked) {
    const answer = await promptText(`Ce modèle peut-il voir ton écran et analyser des images ? [y/N]`, io);
    if (answer === undefined) {
      io.output.write(`${io.styler.muted("Annulé.")}\n`);
      return false;
    }
    canSee = isYes(answer);
  }

  if (canAct === support.declared.includes("tool-calling")
    && canSee === support.declared.includes("vision")) {
    io.output.write(`${io.styler.muted("Aucun changement enregistré.")}\n`);
    return false;
  }
  if (!canAct && !canSee && !shouldRemoveUnsupportedVision) {
    io.output.write(`${io.styler.muted("Aucune capacité enregistrée ; BUDDY ne contrôlera pas l'ordinateur avec ce modèle.")}\n`);
    return false;
  }

  const capabilities = mergeDeclaredCapabilities(support.declared as ModelCapability[], { toolCalling: canAct, vision: canSee });
  state.config = applyModelCapabilities(state.config, provider.id, modelId, provider.baseUrl, capabilities);
  await context.persist();
  io.output.write(`${io.styler.mineral(`Enregistré pour ${provider.id}/${modelId}: ${capabilities.join(", ")}.`)}\n`);
  if (!(canAct && canSee)) {
    io.output.write(`${io.styler.danger("Le contrôle de l'ordinateur nécessite les deux : exécuter des actions et voir l'écran.")}\n`);
  }
  return true;
}

async function offerCapabilitySetup(
  context: CommandContext,
  provider: ProviderDefinition,
  modelId: string,
): Promise<void> {
  const { io, state, env } = context;
  if (!io.interactive || !io.keys) return;
  if (!isComputerConsentGranted(state.config)) return;
  if (!detectX11ComputerHost(env).available) return;
  const support = getComputerModelSupport(provider, modelId);
  if (support.ok) return;

  io.output.write(
    `${io.styler.danger(`Ce modèle ne contrôle pas l'ordinateur avec BUDDY.`)}\n`
    + `${io.styler.muted(support.limitation ?? "Lance /setup pour déclarer les capacités réelles de ce modèle.")}\n`,
  );
}

async function runSetup(context: CommandContext): Promise<void> {
  const { io, state, env } = context;
  const provider = state.providerId ? resolveProviderDefinition(state.config, state.providerId) : undefined;
  const model = state.model;
  const host = detectX11ComputerHost(env);
  const consentStatus = state.config.computer?.consent?.status ?? "not asked";
  const currentMode = state.config.computer?.mode ?? DEFAULT_COMPUTER_MODE;

  io.output.write(`${io.styler.forest("Setup")}\n`);
  io.output.write(
    `  provider     ${io.styler.accent(state.providerId ?? "none")}\n`
    + `  model        ${io.styler.accent(model ?? "none")}\n`,
  );
  io.output.write(
    `  computer     ${host.available ? io.styler.mineral("X11 ready") : io.styler.muted("unavailable: " + (host.reason ?? "X11 not detected"))}\n`
    + `  consent      ${io.styler.accent(consentStatus)}\n`
    + `  mode         ${io.styler.accent(currentMode)}\n`,
  );

  if (!provider || !model) {
    io.output.write(`${io.styler.muted("Configure a provider and model first with /connect and /models.")}\n`);
    return;
  }

  const support = getComputerModelSupport(provider, model);
  const usableCapabilities = support.declared.filter(
    (capability) => !support.unsupported.some((unsupported) => unsupported === capability),
  );
  const hasCapabilities = usableCapabilities.length > 0
    ? usableCapabilities.join(", ")
    : "aucune";
  io.output.write(`  capabilities ${io.styler.accent(hasCapabilities)}\n`);

  if (!support.ok) {
    if (io.interactive && io.keys) {
      io.output.write(`${io.styler.danger("Ce modèle ne peut pas encore contrôler l'ordinateur avec BUDDY.")}\n`);
      await declareCapabilities(context, provider, model, support);
    } else {
      io.output.write(`${io.styler.muted("Lance /setup dans un terminal interactif pour déclarer ce que ce modèle sait faire.")}\n`);
    }
  }

  if (!host.available) {
    if (isWaylandSession(env)) {
      io.output.write(`${io.styler.muted("Native computer control is disabled in Wayland; this adapter requires X11.")}\n`);
    }
    return;
  }

  if (!isComputerConsentGranted(state.config)) {
    if (io.interactive && io.keys) {
      const answer = await promptText("Autoriser le contrôle de l'ordinateur maintenant ? [y/N] (réponse enregistrée, ne sera pas redemandée)", io);
      if (answer !== undefined) {
        const granted = isYes(answer);
        state.config = applyComputerConsentDecision(state.config, granted);
        await context.persist();
        const log = new ComputerActionLog(computerLogPath(env));
        await log.record({
          timestamp: state.config.computer?.consent?.decidedAt ?? new Date().toISOString(),
          tool: "computer_consent",
          target: "x11-local",
          reason: "setup consent",
          decision: granted ? "approved" : "denied",
          outcome: "not-run",
        }).catch(() => undefined);
        io.output.write(
          granted
            ? `${io.styler.mineral("Autorisation enregistrée. Le contrôle de l'ordinateur est activé.")} ${io.styler.muted(context.computer ? "" : "Redémarre BUDDY pour l'activer dans cette session.")}\n`
            : `${io.styler.muted("Contrôle de l'ordinateur désactivé (refusé). Tu peux relancer /setup plus tard.")}\n`,
        );
      }
    } else {
      io.output.write(`${io.styler.muted("Interactive terminal required to record computer consent.")}\n`);
    }
  }

  if (isComputerConsentGranted(state.config) && io.interactive && io.keys) {
    const currentMode = state.config.computer?.mode ?? DEFAULT_COMPUTER_MODE;
    const answer = await promptText(`Mode de contrôle (libre, demande, observation) [${currentMode}]:`, io);
    if (answer !== undefined && answer.length > 0) {
      await setComputerMode(context, answer);
    }
  }
  if (isComputerConsentGranted(state.config) && context.computer === undefined) {
    io.output.write(`${io.styler.muted("Redémarre BUDDY si le contrôle de l'ordinateur n'était pas actif dans cette session.")}\n`);
  }
}


async function runLocalAiCommand(context: CommandContext, argument: string): Promise<void> {
  const { io, state, env } = context;
  const action = argument.trim() || "status";
  if (action === "status") {
    const status = await getLocalAiStatus(env);
    io.output.write(
      io.styler.forest("Local AI") + "\n"
      + "  supported  " + (status.supported ? "yes" : "no") + "\n"
      + "  installed  " + (status.installed ? "yes" : "no") + "\n"
      + "  running    " + (status.running ? "yes" : "no") + "\n"
      + "  model      " + (status.modelId ?? "not configured") + "\n"
      + "  capability " + (status.capabilities.join(", ") || "not verified") + "\n"
      + "  data       " + status.dataDirectory + "\n"
      + (status.reason ? "  reason     " + status.reason + "\n" : ""),
    );
    return;
  }
  if (action === "setup") {
    const hardware = detectLocalAiHardware(env);
    if (!hardware.supported) {
      io.output.write(io.styler.danger(hardware.reason ?? "This device is not supported for the bundled local model.") + "\n");
      return;
    }
    if (!io.interactive || !io.keys) {
      io.output.write(io.styler.danger("Local AI setup requires an interactive terminal. Run buddy local-ai setup instead.\n"));
      return;
    }
    const answer = await promptText(
      "Download the CPU runtime and about 1.6 GB of Qwen3-VL model files? [y/N]",
      io,
    );
    if (!isYes(answer)) {
      io.output.write(io.styler.muted("Installation cancelled. No files were downloaded.\n"));
      return;
    }
    try {
      const result = await installAndStartLocalAi(env, (progress) => {
        const percentage = progress.total && progress.downloaded !== undefined
          ? " " + Math.floor(progress.downloaded / progress.total * 100) + "%"
          : "";
        io.output.write(io.styler.muted(progress.stage + percentage) + "\n");
      });
      state.config = await installLocalAiProviderConfig(state.config, result.modelId, result.capabilities);
      state.providerId = "buddy-local";
      state.model = result.modelId;
      await context.persist();
      io.output.write(io.styler.mineral("Local model installed and configured.") + "\n");
      io.output.write("Verified capabilities: " + result.capabilities.join(", ") + "\n");
      if (!result.capabilities.includes("tool-calling") || !result.capabilities.includes("vision")) {
        io.output.write(io.styler.muted("Chat is available, but full computer control is not enabled because both tool-calling and vision were not verified.\n"));
      }
    } catch (error) {
      io.output.write(io.styler.danger("Local AI setup failed: " + (error instanceof Error ? error.message : String(error)) + "\n"));
    }
    return;
  }
  if (action === "start") {
    try {
      await startLocalAiServer(env);
      io.output.write(io.styler.mineral("Local AI server running at http://127.0.0.1:9931/v1.\n"));
    } catch (error) {
      io.output.write(io.styler.danger("Could not start local AI: " + (error instanceof Error ? error.message : String(error)) + "\n"));
    }
    return;
  }
  if (action === "stop") {
    try {
      const stopped = await stopLocalAiServer(env);
      io.output.write(io.styler.muted(stopped ? "Local AI server stopped.\n" : "No managed local AI server was running.\n"));
    } catch (error) {
      io.output.write(io.styler.danger("Could not stop local AI: " + (error instanceof Error ? error.message : String(error)) + "\n"));
    }
    return;
  }
  io.output.write(io.styler.muted("Usage: /local-ai [setup|status|start|stop]\n"));
}

/** Offer the local model only for a genuinely unconfigured first-run profile. */
export async function offerLocalAiOnFirstRun(context: CommandContext): Promise<void> {
  const { io, state, env } = context;
  if (!io.interactive || !io.keys || state.providerId || state.model || state.config.provider || state.config.model) return;
  if (Object.keys(state.config.providers ?? {}).length > 0) return;
  if (await hasLocalAiSetupBeenOffered(env)) return;
  const hardware = detectLocalAiHardware(env);
  if (!hardware.supported) return;
  const existing = await getLocalAiStatus(env);
  if (existing.installed) {
    io.output.write(io.styler.muted("A local BUDDY model is already installed. Run /local-ai status to inspect it.\n"));
    await markLocalAiSetupOffered(env);
    return;
  }
  io.output.write(
    "\n" + io.styler.forest("Local AI — first launch") + "\n"
    + "BUDDY can install llama.cpp and Qwen3-VL 2B locally (about 1.6 GB of model files).\n"
    + "Everything is stored in your user data directory. No sudo, no system packages and no API key.\n"
    + "The model server listens only on 127.0.0.1. Downloads are verified with SHA-256.\n"
    + "This is optional; you can keep using any other provider later.\n",
  );
  await markLocalAiSetupOffered(env);
  const answer = await promptText("Install and configure local AI now? [y/N]", io);
  if (!isYes(answer)) {
    io.output.write(io.styler.muted("Skipped. Run /local-ai setup at any time.\n"));
    return;
  }
  try {
    const result = await installAndStartLocalAi(env, (progress) => {
      const percentage = progress.total && progress.downloaded !== undefined
        ? " " + Math.floor(progress.downloaded / progress.total * 100) + "%"
        : "";
      io.output.write(io.styler.muted(progress.stage + percentage) + "\n");
    });
    state.config = await installLocalAiProviderConfig(state.config, result.modelId, result.capabilities);
    state.providerId = "buddy-local";
    state.model = result.modelId;
    await context.persist();
    io.output.write(io.styler.mineral("Local model installed, tested and selected.\n"));
    io.output.write("Verified capabilities: " + result.capabilities.join(", ") + "\n");
  } catch (error) {
    io.output.write(io.styler.danger("Local AI installation failed: " + (error instanceof Error ? error.message : String(error)) + "\n"));
    io.output.write(io.styler.muted("You can retry with /local-ai setup.\n"));
  }
}

/** Restart the managed server when this profile selected BUDDY's local provider. */
export async function startConfiguredLocalAi(context: CommandContext): Promise<void> {
  if (context.state.providerId !== "buddy-local" && context.state.config.provider !== "buddy-local") return;
  try {
    await startLocalAiServer(context.env);
    context.io.output.write(context.io.styler.mineral("BUDDY Local AI server ready.\n"));
  } catch (error) {
    context.io.output.write(context.io.styler.danger("BUDDY Local AI is unavailable: " + (error instanceof Error ? error.message : String(error)) + "\n"));
    context.io.output.write(context.io.styler.muted("Run /local-ai setup or /local-ai start after fixing the issue.\n"));
  }
}

async function switchProvider(context: CommandContext, argument: string): Promise<void> {
  const { io, state } = context;
  if (argument.length === 0) {
    io.output.write(`${io.styler.muted("Usage: /provider <provider-id>")}\n`);
    printProviders(context);
    return;
  }
  const provider = resolveProviderDefinition(state.config, argument);
  if (!provider) {
    io.output.write(`${io.styler.danger(`Unknown provider '${argument}'.`)} Run /providers.\n`);
    return;
  }
  state.providerId = provider.id;
  state.config.provider = provider.id;
  state.model = provider.defaultModel;
  state.config.model = provider.defaultModel;
  await context.persist();
  io.output.write(`${io.styler.accent(`Provider set to ${provider.id}.`)} ${io.styler.muted(
    provider.defaultModel ? `Default model: ${provider.defaultModel}. Run /models to change it.` : "Run /models to pick a model.",
  )}\n`);
}

const MODE_DESCRIPTIONS: Record<ComputerMode, string> = {
  libre: "libre : contrôle autonome de l'ordinateur, sans confirmation action par action",
  demande: "demande : BUDDY demande une confirmation avant chaque action sensible ou destructive",
  observation: "observation : seul l'affichage des fenêtres est permis, pas de contrôle",
};

async function setComputerMode(context: CommandContext, argument: string): Promise<void> {
  const { io, state } = context;
  const current = state.config.computer?.mode ?? DEFAULT_COMPUTER_MODE;
  const consentStatus = state.config.computer?.consent?.status ?? "non demandé";
  if (argument.length === 0) {
    io.output.write(`${io.styler.accent(`Mode de contrôle : ${current} — ${MODE_DESCRIPTIONS[current]}`)}\n`);
    io.output.write(`${io.styler.muted("Consentement : " + consentStatus + ". Choisis : " + COMPUTER_MODES.join(", ") + ".")}\n`);
    io.output.write(`${io.styler.muted("Arrêt d'urgence : /stop ou Ctrl+K. Révoquer le consentement : /computer revoke.")}\n`);
    return;
  }
  if (argument === "revoke" || argument === "revoquer" || argument === "révoquer") {
    await revokeComputerConsent(context);
    return;
  }
  if (!isComputerMode(argument)) {
    io.output.write(`${io.styler.danger("Mode inconnu '" + argument + "'.")} ${io.styler.muted("Choisis : " + COMPUTER_MODES.join(", ") + ", ou revoke pour révoquer le consentement.")}\n`);
    return;
  }
  state.config = { ...state.config, computer: { ...state.config.computer, mode: argument } };
  await context.persist();
  if (context.computer) context.computer.mode = argument;
  io.output.write(`${io.styler.accent(`Mode de contrôle réglé sur ${argument} — ${MODE_DESCRIPTIONS[argument]}.`)}\n`);
}

/**
 * Revokes the one-time computer consent: persists the denial first (so the
 * next launch stays disabled), then latches the session stop. /resume and
 * the agent loop both re-check consent, so revocation cannot be undone
 * in-session; granting again goes through /setup.
 */
async function revokeComputerConsent(context: CommandContext): Promise<void> {
  const { io, state, env } = context;
  if (!isComputerConsentGranted(state.config)) {
    io.output.write(`${io.styler.muted("Consentement déjà non accordé : le contrôle de l'ordinateur est désactivé.")}\n`);
    return;
  }
  state.config = applyComputerConsentDecision(state.config, false);
  await context.persist();
  context.computer?.halt("Computer consent revoked by the user with /computer revoke.");
  const log = new ComputerActionLog(computerLogPath(env));
  await log.record({
    timestamp: state.config.computer?.consent?.decidedAt ?? new Date().toISOString(),
    tool: "computer_consent",
    target: "x11-local",
    reason: "consent revoked",
    decision: "denied",
    outcome: "not-run",
  }).catch(() => undefined);
  io.output.write(`${io.styler.mineral("Consentement révoqué.")} ${io.styler.muted("Contrôle de l'ordinateur désactivé, y compris au prochain lancement. Relance /setup pour le réaccorder.")}\n`);
}

function stopComputer(context: CommandContext): void {
  const { io, computer } = context;
  if (!computer) {
    io.output.write(`${io.styler.muted("Computer control is not active; nothing to stop.")}\n`);
    return;
  }
  computer.halt("Stopped by the user with /stop.");
  io.output.write(`${io.styler.danger("Computer control stopped.")} ${io.styler.muted("Use /resume to re-enable it.")}\n`);
}

function resumeComputer(context: CommandContext): void {
  const { io, computer } = context;
  if (!isComputerConsentGranted(context.state.config)) {
    io.output.write(`${io.styler.danger("Consentement non accordé : relance /setup pour autoriser le contrôle de l'ordinateur.")}\n`);
    return;
  }
  if (!computer) {
    io.output.write(`${io.styler.muted("Computer control is not active.")}\n`);
    return;
  }
  computer.resume();
  io.output.write(`${io.styler.accent("Computer control resumed.")}\n`);
}

function validateBaseUrl(baseUrl: string): string | undefined {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return "The base URL must be an absolute http(s) URL.";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return "The base URL must use http or https.";
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !loopback) {
    return "Remote endpoints must use https. http is only allowed for loopback addresses.";
  }
  return undefined;
}
