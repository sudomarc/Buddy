import { OpenAICompatibleProvider, type ComputerController, type CredentialVaultService } from "@buddy/core";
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
  { command: "/computer [mode]", description: "Show or set computer control mode: libre, demande, observation" },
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
      await connectProvider(context);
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

async function connectProvider(context: CommandContext): Promise<void> {
  const { io, state } = context;
  const providers = listProviders(state.config);
  const items: PickerItem[] = providers.map((provider) => ({
    value: provider.id,
    label: provider.label,
    detail: provider.baseUrl || provider.note,
    ...(provider.id === state.providerId ? { current: true } : {}),
  }));

  const chosenId = await selectOne("Connect a provider", items, io);
  if (!chosenId) return;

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
  if (state.model) state.config.model = state.model;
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

  const items: PickerItem[] = models.map((id) => ({
    value: id,
    label: id,
    ...(id === state.model ? { current: true } : {}),
  }));
  const chosen = await selectOne(`Models — ${provider.label}`, items, io);
  if (!chosen) return;

  state.model = chosen;
  state.config.model = chosen;
  await context.persist();
  io.output.write(`${io.styler.accent(`Model set to ${chosen}.`)}\n`);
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
  state.model = undefined;
  state.config.model = undefined;
  await context.persist();
  io.output.write(`${io.styler.accent(`Provider set to ${provider.id}.`)} ${io.styler.muted("Run /models to pick a model.")}\n`);
}

async function setComputerMode(context: CommandContext, argument: string): Promise<void> {
  const { io, state } = context;
  const current = state.config.computer?.mode ?? DEFAULT_COMPUTER_MODE;
  const consent = state.config.computer?.consent?.status ?? "not asked";
  if (argument.length === 0) {
    io.output.write(`${io.styler.accent(`Computer control mode: ${current}.`)} ${io.styler.muted("Consent: " + consent + ". Choose: " + COMPUTER_MODES.join(", ") + ".")}\n`);
    io.output.write(`${io.styler.muted("Emergency stop: /stop or Ctrl+K.")}\n`);
    return;
  }
  if (!isComputerMode(argument)) {
    io.output.write(`${io.styler.danger("Unknown mode '" + argument + "'.")} ${io.styler.muted("Choose: " + COMPUTER_MODES.join(", ") + ".")}\n`);
    return;
  }
  state.config = { ...state.config, computer: { ...state.config.computer, mode: argument } };
  await context.persist();
  if (context.computer) context.computer.mode = argument;
  io.output.write(`${io.styler.accent(`Computer control mode set to ${argument}.`)}\n`);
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
