#!/usr/bin/env node
import {
  optionalValue,
  parseArgs,
  parsePositiveInteger,
  requireValue,
  UsageError,
} from "./args.js";
import { runDemo } from "./demo.js";
import { runDoctor } from "./doctor.js";
import { runModels } from "./models.js";
import {
  demoHelp,
  doctorHelp,
  generalHelp,
  modelsHelp,
  runHelp,
  writeErr,
  writeOut,
} from "./output.js";
import { DEFAULT_API_KEY_ENV, validateEnvName } from "./runtime.js";
import { runPrompt } from "./run.js";
import { CLI_VERSION } from "./version.js";

async function dispatch(argv: readonly string[], signal: AbortSignal): Promise<number> {
  const command = argv[0];
  const rest = argv.slice(1);

  if (command === undefined || command === "help" || command === "-h" || command === "--help") {
    writeOut(generalHelp());
    return 0;
  }
  if (command === "version" || command === "-v" || command === "--version") {
    writeOut(`buddy ${CLI_VERSION}`);
    return 0;
  }

  const helpRequested = rest.includes("-h") || rest.includes("--help");

  switch (command) {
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
        value: ["base-url", "api-key-env"],
        boolean: ["json"],
      });
      if (args.positionals.length > 0) throw new UsageError("models does not accept positional arguments.");
      const baseUrl = requireValue(args, "base-url");
      const apiKeyEnv = validateEnvName(optionalValue(args, "api-key-env") ?? DEFAULT_API_KEY_ENV);
      return runModels(baseUrl, apiKeyEnv, args.switches.has("json"), signal);
    }
    case "run": {
      if (helpRequested) {
        writeOut(runHelp());
        return 0;
      }
      const args = parseArgs(rest, {
        value: ["base-url", "model", "system", "api-key-env", "max-steps"],
        boolean: ["json"],
      });
      const prompt = args.positionals.join(" ").trim();
      if (prompt.length === 0) throw new UsageError("run requires a prompt.");
      const baseUrl = requireValue(args, "base-url");
      const model = requireValue(args, "model");
      const apiKeyEnv = validateEnvName(optionalValue(args, "api-key-env") ?? DEFAULT_API_KEY_ENV);
      const rawMaxSteps = optionalValue(args, "max-steps");
      const maxSteps = rawMaxSteps === undefined ? 8 : parsePositiveInteger(rawMaxSteps, "--max-steps");
      if (maxSteps > 32) throw new UsageError("--max-steps must be between 1 and 32.");
      const system = optionalValue(args, "system");
      return runPrompt({
        baseUrl,
        model,
        apiKeyEnv,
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
