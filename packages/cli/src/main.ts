#!/usr/bin/env node
import {
  optionalValue,
  parseArgs,
  parsePositiveInteger,
  UsageError,
} from "./args.js";
import { runDemo } from "./demo.js";
import { runDoctor } from "./doctor.js";
import { runModels } from "./models.js";
import {
  analyzeHelp,
  authHelp,
  demoHelp,
  doctorHelp,
  generalHelp,
  modelsHelp,
  localAiHelp,
  providersHelp,
  runHelp,
  tuiHelp,
  writeErr,
  writeOut,
} from "./output.js";
import { runAuthList, runAuthLogin, runAuthLogout } from "./auth.js";
import { listProviders } from "./config/active.js";
import { readConfig, writeConfig } from "./config/store.js";
import { installAndStartLocalAi, getLocalAiStatus, installLocalAiProviderConfig, startLocalAiServer, stopLocalAiServer, removeLocalAi } from "./local-ai.js";
import { validateEnvName } from "./runtime.js";
import { resolveDisplayForCli } from "./display.js";
import { runPrompt } from "./run.js";
import { collectAnalyzeSnapshot, formatAnalyzeReport, proposalsForSnapshot } from "./analyze.js";
import { runTui } from "./tui/app.js";
import { CLI_VERSION } from "./version.js";

async function dispatch(argv: readonly string[], signal: AbortSignal): Promise<number> {
  const command = argv[0];
  const rest = argv.slice(1);

  if (command === "help" || command === "-h" || command === "--help") {
    writeOut(generalHelp());
    return 0;
  }
  if (command === "version" || command === "-v" || command === "--version") {
    writeOut(`buddy ${CLI_VERSION}`);
    return 0;
  }
  if (command === undefined) {
    return runTui({ input: process.stdin, output: process.stdout, env: process.env, version: CLI_VERSION });
  }

  const helpRequested = rest.includes("-h") || rest.includes("--help");

  switch (command) {
    case "tui": {
      if (helpRequested) {
        writeOut(tuiHelp());
        return 0;
      }
      if (rest.length > 0) throw new UsageError("tui does not accept positional arguments.");
      return runTui({ input: process.stdin, output: process.stdout, env: process.env, version: CLI_VERSION });
    }
    case "auth": {
      if (helpRequested) {
        writeOut(authHelp());
        return 0;
      }
      return dispatchAuth(rest);
    }
    case "providers": {
      if (helpRequested) {
        writeOut(providersHelp());
        return 0;
      }
      const args = parseArgs(rest);
      if (args.positionals.length > 0) throw new UsageError("providers does not accept positional arguments.");
      return runProviders();
    }
    case "doctor": {
      if (helpRequested) {
        writeOut(doctorHelp());
        return 0;
      }
      const args = parseArgs(rest, { boolean: ["json"] });
      if (args.positionals.length > 0) throw new UsageError("doctor does not accept positional arguments.");
      return runDoctor(args.switches.has("json"));
    }
    case "demo": {
      if (helpRequested) {
        writeOut(demoHelp());
        return 0;
      }
      const args = parseArgs(rest);
      if (args.positionals.length > 0) throw new UsageError("demo does not accept positional arguments.");
      return runDemo();
    }
    case "models": {
      if (helpRequested) {
        writeOut(modelsHelp());
        return 0;
      }
      const args = parseArgs(rest, {
        value: ["base-url", "api-key-env", "provider"],
        boolean: ["json"],
      });
      if (args.positionals.length > 0) throw new UsageError("models does not accept positional arguments.");
      const baseUrl = optionalValue(args, "base-url");
      const apiKeyEnv = optionalValue(args, "api-key-env");
      if (apiKeyEnv !== undefined) validateEnvName(apiKeyEnv);
      const provider = optionalValue(args, "provider");
      await ensureLocalAiProvider(provider);
      return runModels({
        ...(baseUrl === undefined ? {} : { baseUrl }),
        ...(apiKeyEnv === undefined ? {} : { apiKeyEnv }),
        ...(provider === undefined ? {} : { provider }),
        json: args.switches.has("json"),
        signal,
      });
    }
    case "local-ai": {
      if (helpRequested) {
        writeOut(localAiHelp());
        return 0;
      }
      return dispatchLocalAi(rest);
    }
    case "analyze": {
      if (helpRequested) {
        writeOut(analyzeHelp());
        return 0;
      }
      const args = parseArgs(rest, { boolean: ["json"] });
      if (args.positionals.length > 0) throw new UsageError("analyze does not accept positional arguments.");
      const snapshot = await collectAnalyzeSnapshot(process.env);
      const proposals = proposalsForSnapshot(snapshot);
      if (args.switches.has("json")) {
        writeOut(JSON.stringify({ snapshot, proposals }, null, 2));
      } else {
        writeOut(formatAnalyzeReport(snapshot, proposals));
      }
      return 0;
    }
    case "run": {
      if (helpRequested) {
        writeOut(runHelp());
        return 0;
      }
      const args = parseArgs(rest, {
        value: ["base-url", "model", "system", "api-key-env", "max-steps", "provider"],
        boolean: ["json"],
      });
      const prompt = args.positionals.join(" ").trim();
      if (prompt.length === 0) throw new UsageError("run requires a prompt.");
      const baseUrl = optionalValue(args, "base-url");
      const model = optionalValue(args, "model");
      const provider = optionalValue(args, "provider");
      await ensureLocalAiProvider(provider);
      const apiKeyEnv = optionalValue(args, "api-key-env");
      if (apiKeyEnv !== undefined) validateEnvName(apiKeyEnv);
      const rawMaxSteps = optionalValue(args, "max-steps");
      const maxSteps = rawMaxSteps === undefined ? 8 : parsePositiveInteger(rawMaxSteps, "--max-steps");
      if (maxSteps > 32) throw new UsageError("--max-steps must be between 1 and 32.");
      const system = optionalValue(args, "system");
      return runPrompt({
        ...(baseUrl === undefined ? {} : { baseUrl }),
        ...(model === undefined ? {} : { model }),
        ...(provider === undefined ? {} : { provider }),
        ...(apiKeyEnv === undefined ? {} : { apiKeyEnv }),
        prompt,
        maxSteps,
        json: args.switches.has("json"),
        ...(system === undefined ? {} : { system }),
        signal,
      });
    }
    default:
      throw new UsageError(`Unknown command '${command}'.`);
  }
}



async function ensureLocalAiProvider(providerId?: string): Promise<void> {
  const activeProvider = providerId ?? (await readConfig(process.env)).provider;
  if (activeProvider === "buddy-local") {
    writeErr("Starting the managed BUDDY Local AI server...");
    await startLocalAiServer(process.env);
  }
}

async function dispatchLocalAi(rest: readonly string[]): Promise<number> {
  const action = rest[0] ?? "status";
  if (rest.length > 1) throw new UsageError("local-ai accepts one action: setup, status, start, stop or remove.");
  if (action === "setup") {
    writeOut("BUDDY will download llama.cpp and the Qwen3-VL 2B model into your user data directory. No system packages or sudo are required.");
    const result = await installAndStartLocalAi(process.env, (progress) => {
      const percentage = progress.total && progress.downloaded !== undefined
        ? " " + Math.floor(progress.downloaded / progress.total * 100) + "%"
        : "";
      writeErr(progress.stage + percentage);
    });
    const config = await readConfig(process.env);
    await writeConfig(await installLocalAiProviderConfig(config, result.modelId, result.capabilities), process.env);
    writeOut("Local AI is ready. Provider: buddy-local. Model: " + result.modelId);
    writeOut("Verified capabilities: " + result.capabilities.join(", "));
    return 0;
  }
  if (action === "status") {
    const status = await getLocalAiStatus(process.env);
    writeOut([
      "Supported: " + status.supported,
      "Installed: " + status.installed,
      "Running: " + status.running,
      "Model files: " + status.modelInstalled,
      "Model: " + (status.modelId ?? "not configured"),
      "Capabilities: " + (status.capabilities.join(", ") || "not verified"),
      "Data: " + status.dataDirectory,
      ...(status.reason ? ["Reason: " + status.reason] : []),
    ].join("\n"));
    return 0;
  }
  if (action === "start") {
    await startLocalAiServer(process.env);
    writeOut("BUDDY Local AI server is running at http://127.0.0.1:9931/v1.");
    return 0;
  }
  if (action === "stop") {
    const stopped = await stopLocalAiServer(process.env);
    writeOut(stopped ? "BUDDY Local AI server stopped." : "No managed BUDDY Local AI server was running.");
    return 0;
  }
  if (action === "remove") {
    const config = await readConfig(process.env);
    await removeLocalAi(process.env);
    if (config.provider === "buddy-local") {
      const { provider: _provider, model: _model, ...fallback } = config;
      await writeConfig(fallback, process.env);
    }
    writeOut("BUDDY Local AI files and configuration removed.");
    return 0;
  }
  throw new UsageError("Unknown local-ai action '" + action + "'. Use setup, status, start or stop.");
}

async function dispatchAuth(rest: readonly string[]): Promise<number> {
  const action = rest[0];
  if (action === undefined || action === "list") {
    const args = parseArgs(rest.slice(1), { boolean: ["json"] });
    if (args.positionals.length > 0) throw new UsageError("auth list does not accept positional arguments.");
    return runAuthList({ json: args.switches.has("json"), env: process.env });
  }
  if (action === "login") {
    const args = parseArgs(rest.slice(1), {
      value: ["provider", "base-url"],
      boolean: ["json", "key-stdin"],
    });
    if (args.positionals.length > 1) throw new UsageError("auth login accepts at most one provider.");
    const positional = args.positionals[0];
    const provider = optionalValue(args, "provider") ?? positional;
    if (positional !== undefined && optionalValue(args, "provider") !== undefined) {
      throw new UsageError("Give the provider either as an argument or with --provider, not both.");
    }
    const baseUrl = optionalValue(args, "base-url");
    return runAuthLogin({
      ...(provider === undefined ? {} : { providerId: provider }),
      ...(baseUrl === undefined ? {} : { baseUrl }),
      keyFromStdin: args.switches.has("key-stdin"),
      json: args.switches.has("json"),
      env: process.env,
    });
  }
  if (action === "logout") {
    const args = parseArgs(rest.slice(1), { boolean: ["json"] });
    const provider = args.positionals[0];
    if (args.positionals.length > 1) throw new UsageError("auth logout accepts at most one provider.");
    return runAuthLogout({
      ...(provider === undefined ? {} : { providerId: provider }),
      json: args.switches.has("json"),
      env: process.env,
    });
  }
  throw new UsageError(`Unknown auth action '${action}'. Use 'buddy auth --help'.`);
}

async function runProviders(): Promise<number> {
  const config = await readConfig(process.env);
  for (const provider of listProviders(config)) {
    const endpoint = provider.baseUrl || "no endpoint configured";
    writeOut(`${provider.id}\t${provider.label}\t${endpoint}`);
  }
  return 0;
}

async function main(): Promise<number> {
  const controller = new AbortController();
  let interrupted = false;
  process.on("SIGINT", () => {
    if (interrupted) {
      writeErr("Interrupted again; exiting.");
      process.exit(130);
    }
    interrupted = true;
    writeErr("Interrupted; stopping the current operation...");
    controller.abort(new Error("Interrupted by user."));
  });

  try {
    // Auto-detect X11 DISPLAY when not exported, so every sub-process
    // (including shell_run) inherits it without the user exporting DISPLAY.
    await resolveDisplayForCli({ env: process.env });

    return await dispatch(process.argv.slice(2), controller.signal);
  } catch (error) {
    if (error instanceof UsageError) {
      writeErr(`buddy: ${error.message}`);
      writeErr("Run 'buddy help' or 'buddy <command> --help' for usage.");
      return 2;
    }
    const message = error instanceof Error ? error.message : String(error);
    writeErr(`buddy: ${message}`);
    if (process.env.BUDDY_DEBUG === "1" && error instanceof Error && error.stack) {
      writeErr(error.stack);
    }
    return 1;
  }
}

void main().then((code) => {
  process.exitCode = code;
});
