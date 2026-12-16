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
  authHelp,
  demoHelp,
  doctorHelp,
  generalHelp,
  modelsHelp,
  providersHelp,
  runHelp,
  tuiHelp,
  writeErr,
  writeOut,
} from "./output.js";
import { runAuthList, runAuthLogin, runAuthLogout } from "./auth.js";
import { listProviders } from "./config/active.js";
import { readConfig } from "./config/store.js";
import { validateEnvName } from "./runtime.js";
import { runPrompt } from "./run.js";
import { runTui } from "./tui/app.js";
import { initializeCliScheduler, shutdownCliScheduler } from "./scheduler.js";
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
      return runModels({
        ...(baseUrl === undefined ? {} : { baseUrl }),
        ...(apiKeyEnv === undefined ? {} : { apiKeyEnv }),
        ...(provider === undefined ? {} : { provider }),
        json: args.switches.has("json"),
        signal,
      });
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
    case "schedule": {
      if (helpRequested) {
        writeOut(scheduleHelp());
        return 0;
      }
      return dispatchSchedule(rest);
    }
    default:
      throw new UsageError(`Unknown command '${command}'.`);
  }
}

function scheduleHelp(): string {
  return `Usage: buddy schedule <subcommand> [options]

Manage scheduled tasks.

Subcommands:
  create    Create a new scheduled task
  list      List all scheduled tasks
  run       Run a scheduled task immediately
  remove    Remove a scheduled task
  enable    Enable a scheduled task
  disable   Disable a scheduled task
  stats     Show scheduler statistics

Options:
  -h, --help     Show this help message
  --json         Output JSON

Examples:
  buddy schedule create --name "daily-backup" --tool file_write --args '{"path":"/backup.txt","content":"backup"}' --recurrence '{"type":"daily","at":"02:00"}'
  buddy schedule list
  buddy schedule run <task-id>
  buddy schedule remove <task-id>
  buddy schedule enable <task-id>
  buddy schedule disable <task-id>
  buddy schedule stats`;
}

async function dispatchSchedule(rest: readonly string[]): Promise<number> {
  const subcommand = rest[0];
  const args = rest.slice(1);

  // Import scheduler functions dynamically to avoid circular deps
  const {
    createSchedule,
    listSchedules,
    runSchedule,
    removeSchedule,
    enableSchedule,
    disableSchedule,
    getSchedulerStats,
    initializeCliScheduler,
    shutdownCliScheduler
  } = await import("./scheduler.js");

  await initializeCliScheduler();

  try {
    switch (subcommand) {
      case "create": {
        const createArgs = parseArgs(args, {
          value: ["name", "description", "tool", "arguments", "recurrence", "priority", "max-failures", "tags"],
          boolean: ["json"],
        });
        if (createArgs.positionals.length > 0) throw new UsageError("schedule create does not accept positional arguments.");

        const name = optionalValue(createArgs, "name");
        const description = optionalValue(createArgs, "description");
        const tool = optionalValue(createArgs, "tool");
        const argumentsStr = optionalValue(createArgs, "arguments");
        const recurrenceStr = optionalValue(createArgs, "recurrence");
        const priority = optionalValue(createArgs, "priority");
        const maxFailuresStr = optionalValue(createArgs, "max-failures");
        const tagsStr = optionalValue(createArgs, "tags");

        if (!name) throw new UsageError("schedule create requires --name");
        if (!tool) throw new UsageError("schedule create requires --tool");
        if (!argumentsStr) throw new UsageError("schedule create requires --arguments");
        if (!recurrenceStr) throw new UsageError("schedule create requires --recurrence");

        let parsedArgs: Record<string, unknown>;
        let parsedRecurrence: any;
        let parsedTags: string[] = [];

        try {
          parsedArgs = JSON.parse(argumentsStr);
        } catch {
          throw new UsageError("--arguments must be valid JSON");
        }

        try {
          parsedRecurrence = JSON.parse(recurrenceStr);
        } catch {
          throw new UsageError("--recurrence must be valid JSON");
        }

        if (tagsStr) {
          try {
            parsedTags = JSON.parse(tagsStr);
          } catch {
            parsedTags = tagsStr.split(",").map(t => t.trim());
          }
        }

        const task = await createSchedule({
          name,
          description: description ?? "",
          tool,
          arguments: parsedArgs,
          recurrence: parsedRecurrence,
          priority: priority as any,
          maxFailures: maxFailuresStr ? parsePositiveInteger(maxFailuresStr, "--max-failures") : undefined,
          tags: parsedTags,
        });

        if (createArgs.switches.has("json")) {
          writeOut(JSON.stringify(task, null, 2));
        } else {
          writeOut(`Created scheduled task: ${task.id} (${task.name})`);
        }
        return 0;
      }
      case "list": {
        const listArgs = parseArgs(args, { boolean: ["json"] });
        if (listArgs.positionals.length > 0) throw new UsageError("schedule list does not accept positional arguments.");

        const tasks = await listSchedules();

        if (listArgs.switches.has("json")) {
          writeOut(JSON.stringify(tasks, null, 2));
        } else {
          if (tasks.length === 0) {
            writeOut("No scheduled tasks.");
          } else {
            for (const task of tasks) {
              const status = task.enabled ? (task.status === "running" ? "running" : "scheduled") : "disabled";
              writeOut(`${task.id}\t${task.name}\t${status}\t${task.nextRunAt ?? "never"}`);
            }
          }
        }
        return 0;
      }
      case "run": {
        const runArgs = parseArgs(args, { boolean: ["json"] });
        if (runArgs.positionals.length !== 1) throw new UsageError("schedule run requires a task ID.");

        const id = runArgs.positionals[0] as string;
        const result = await runSchedule(id);

        if (runArgs.switches.has("json")) {
          writeOut(JSON.stringify(result, null, 2));
        } else if (result.success) {
          writeOut(`Task ${id} executed successfully.`);
        } else {
          writeErr(`Task ${id} failed: ${result.error}`);
          return 1;
        }
        return 0;
      }
      case "remove": {
        const removeArgs = parseArgs(args, { boolean: ["json"] });
        if (removeArgs.positionals.length !== 1) throw new UsageError("schedule remove requires a task ID.");

        const id = removeArgs.positionals[0] as string;
        const success = await removeSchedule(id);

        if (removeArgs.switches.has("json")) {
          writeOut(JSON.stringify({ success }));
        } else if (success) {
          writeOut(`Task ${id} removed.`);
        } else {
          writeErr(`Task ${id} not found.`);
          return 1;
        }
        return 0;
      }
      case "enable": {
        const enableArgs = parseArgs(args, { boolean: ["json"] });
        if (enableArgs.positionals.length !== 1) throw new UsageError("schedule enable requires a task ID.");

        const id = enableArgs.positionals[0] as string;
        const success = await enableSchedule(id);

        if (enableArgs.switches.has("json")) {
          writeOut(JSON.stringify({ success }));
        } else if (success) {
          writeOut(`Task ${id} enabled.`);
        } else {
          writeErr(`Task ${id} not found.`);
          return 1;
        }
        return 0;
      }
      case "disable": {
        const disableArgs = parseArgs(args, { boolean: ["json"] });
        if (disableArgs.positionals.length !== 1) throw new UsageError("schedule disable requires a task ID.");

        const id = disableArgs.positionals[0] as string;
        const success = await disableSchedule(id);

        if (disableArgs.switches.has("json")) {
          writeOut(JSON.stringify({ success }));
        } else if (success) {
          writeOut(`Task ${id} disabled.`);
        } else {
          writeErr(`Task ${id} not found.`);
          return 1;
        }
        return 0;
      }
      case "stats": {
        const statsArgs = parseArgs(args, { boolean: ["json"] });
        if (statsArgs.positionals.length > 0) throw new UsageError("schedule stats does not accept positional arguments.");

        const stats = await getSchedulerStats();

        if (statsArgs.switches.has("json")) {
          writeOut(JSON.stringify(stats, null, 2));
        } else {
          writeOut(`Total tasks: ${stats.totalTasks}`);
          writeOut(`Scheduled: ${stats.scheduled}`);
          writeOut(`Running: ${stats.running}`);
          writeOut(`Completed: ${stats.completed}`);
          writeOut(`Failed: ${stats.failed}`);
          writeOut(`Cancelled: ${stats.cancelled}`);
          writeOut(`Paused: ${stats.paused}`);
          if (stats.nextRunAt) writeOut(`Next run: ${stats.nextRunAt}`);
        }
        return 0;
      }
      default:
        throw new UsageError(`Unknown schedule subcommand '${subcommand}'. Use 'buddy schedule --help'.`);
    }
  } finally {
    await shutdownCliScheduler();
  }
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
