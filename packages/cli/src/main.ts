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
  presenceHelp,
  memoryHelp,
  voiceHelp,
  connectorHelp,
  missionHelp,
  companionHelp,
  initiativeHelp,
  providersHelp,
  resetHelp,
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
import { runReset } from "./reset.js";
import { collectAnalyzeSnapshot, formatAnalyzeReport, proposalsForSnapshot } from "./analyze.js";
import { runTui } from "./tui/app.js";
import {
  daemonStatus, formatStatus, generateBrief, installDaemon, readJournal,
  readPresenceConfig, readTasks, runDaemon, runDaemonWorker, startDaemonProcess,
  stopDaemon, uninstallDaemon, validBriefTime, writePresenceConfig, writeTasks,
  appendJournal,
} from "./presence.js";
import {
  MEMORY_CATEGORIES, correctMemory, exportMemories, exportToFile, forgetMemory,
  formatMemory, importFromFile, listMemories, memoryProfile, remember, searchMemories,
} from "./memory.js";
import type { MemoryCategory } from "@buddy/core";
import {
  formatVoiceStatus, handleVoiceIntent, readVoiceConfig, recordAudio, speak,
  stopSpeaking, transcribeFile, voiceStatus, wakeWordHeard, writeVoiceConfig,
} from "./voice.js";
import {
  calendarAdd, calendarFindSlot, calendarList, connectConnector, connectorStatus,
  disconnectConnector, githubCreatePr, githubIssues, mailDraft, mailList,
  mailSendDraft, remoteTasks, shellRun, webFetch, webScreenshot,
  type ConnectorId,
} from "./connectors.js";
import {
  formatMissionList, getMission, missionReport, planMission, readMissions,
  runMission, runMissionBackground,
} from "./missions.js";
import {
  createPairingCode, notify, readCompanion, requestApproval, revokeDevice, serveCompanion,
} from "./companion.js";
import {
  formatInitiatives, initiativeStats, rateInitiative, readInitiative,
  scanInitiatives, writeInitiative,
} from "./initiative.js";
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
    case "reset": {
      if (helpRequested) {
        writeOut(resetHelp());
        return 0;
      }
      const args = parseArgs(rest, { boolean: ["yes", "dry-run", "keep-local-ai"] });
      if (args.positionals.length > 0) throw new UsageError("reset does not accept positional arguments.");
      return runReset({
        yes: args.switches.has("yes"),
        dryRun: args.switches.has("dry-run"),
        keepLocalAi: args.switches.has("keep-local-ai"),
        env: process.env,
      });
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

    case "daemon": {
      if (helpRequested) { writeOut(presenceHelp()); return 0; }
      return dispatchDaemon(rest);
    }
    case "status": {
      if (helpRequested) { writeOut(presenceHelp()); return 0; }
      const args = parseArgs(rest, { boolean: ["json"] });
      if (args.positionals.length > 0) throw new UsageError("status does not accept positional arguments.");
      const status = await daemonStatus(process.env);
      writeOut(args.switches.has("json") ? JSON.stringify(status, null, 2) : formatStatus(status));
      return status.running ? 0 : 3;
    }
    case "brief": {
      if (helpRequested) { writeOut(presenceHelp()); return 0; }
      if (rest.length > 0) throw new UsageError("brief does not accept arguments.");
      writeOut(await generateBrief(process.env));
      return 0;
    }
    case "journal": {
      if (helpRequested) { writeOut(presenceHelp()); return 0; }
      const args = parseArgs(rest, { value: ["limit"] });
      const limit = args.values.has("limit") ? parsePositiveInteger(args.values.get("limit")!, "--limit") : 20;
      const entries = await readJournal(limit, process.env);
      writeOut(entries.length === 0 ? "Journal is empty." :
        entries.map((e) => `${e.at}  ${e.action}: ${e.result}${e.proof ? ` [proof: ${e.proof}]` : ""}`).join("\n"));
      return 0;
    }
    case "task": {
      if (helpRequested) { writeOut(presenceHelp()); return 0; }
      return dispatchTask(rest);
    }
    case "autonomy": {
      if (helpRequested) { writeOut(presenceHelp()); return 0; }
      if (rest[0] === "off") {
        await uninstallDaemon(process.env);
        writeOut("Autonomy off: daemon stopped and removed, consent revoked. Journal kept.");
        return 0;
      }
      throw new UsageError("Use 'buddy autonomy off' to revoke daemon consent.");
    }

    case "memory": {
      if (helpRequested) { writeOut(memoryHelp()); return 0; }
      return dispatchMemory(rest);
    }
    case "remember": {
      const text = rest.join(" ").trim();
      if (!text) throw new UsageError("remember requires a fact.");
      const record = await remember(text, "fact", "cli", process.env);
      writeOut(`Remembered ${formatMemory(record)}`);
      return 0;
    }
    case "forget": {
      const query = rest.join(" ").trim();
      if (!query) throw new UsageError("forget requires an id or a query.");
      const record = await forgetMemory(query, process.env);
      writeOut(`Forgotten: ${formatMemory(record)}`);
      return 0;
    }

    case "voice": {
      if (helpRequested) { writeOut(voiceHelp()); return 0; }
      return dispatchVoice(rest);
    }
    case "speak": {
      if (helpRequested) { writeOut(voiceHelp()); return 0; }
      const args = parseArgs(rest, { value: ["out"], boolean: ["no-play"] });
      const text = args.positionals.join(" ").trim();
      if (!text) throw new UsageError("speak requires text.");
      const out = await speak(text, {
        ...(optionalValue(args, "out") ? { out: optionalValue(args, "out") } : {}),
        play: !args.switches.has("no-play"),
      }, process.env);
      writeOut(`Spoken audio: ${out}`);
      return 0;
    }
    case "listen": {
      if (helpRequested) { writeOut(voiceHelp()); return 0; }
      const args = parseArgs(rest, { value: ["seconds", "file"] });
      const file = optionalValue(args, "file") ??
        await recordAudio(Number(optionalValue(args, "seconds") ?? 5),
          `${process.env.BUDDY_CONFIG_DIR ?? "/tmp"}/listen-${Date.now()}.wav`, process.env);
      writeOut(await transcribeFile(file, process.env));
      return 0;
    }

    case "connector": case "mail": case "calendar": case "github": case "web": case "tasks-remote": {
      if (helpRequested) { writeOut(connectorHelp()); return 0; }
      return dispatchConnectors(command, rest);
    }
    case "shell": {
      if (helpRequested) { writeOut(connectorHelp()); return 0; }
      const args = parseArgs(rest, { boolean: ["yes"] });
      const commandText = args.positionals.join(" ").trim();
      if (!commandText) throw new UsageError("shell requires a command.");
      writeOut(await shellRun(commandText, args.switches.has("yes"), process.env));
      return 0;
    }

    case "mission": {
      if (helpRequested) { writeOut(missionHelp()); return 0; }
      return dispatchMission(rest);
    }

    case "companion": case "approval": {
      if (helpRequested) { writeOut(companionHelp()); return 0; }
      return dispatchCompanion(command, rest);
    }

    case "initiative": {
      if (helpRequested) { writeOut(initiativeHelp()); return 0; }
      return dispatchInitiative(rest);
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



async function dispatchDaemon(rest: readonly string[]): Promise<number> {
  const action = rest[0] ?? "status";
  if (action === "run") return runDaemon(process.env);
  if (action === "worker") return runDaemonWorker(process.env);
  if (action === "status") {
    const status = await daemonStatus(process.env);
    writeOut(formatStatus(status));
    return status.running ? 0 : 3;
  }
  if (action === "install") {
    const args = parseArgs(rest.slice(1), { boolean: ["yes"], value: ["brief-time"] });
    const briefTime = optionalValue(args, "brief-time");
    const result = await installDaemon(
      { yes: args.switches.has("yes"), ...(briefTime ? { briefTime } : {}) }, process.env);
    writeOut(`Daemon installed (${result.mode} mode) with your consent. Revoke anytime: buddy daemon uninstall`);
    writeOut(formatStatus(result.status));
    return 0;
  }
  if (action === "start") {
    const config = await readPresenceConfig(process.env);
    if (config.consent !== "granted") throw new UsageError("Daemon not installed. Run: buddy daemon install --yes");
    const pid = await startDaemonProcess(process.env);
    await appendJournal({ action: "daemon start", result: `supervisor pid ${pid}` }, process.env);
    writeOut(formatStatus(await daemonStatus(process.env)));
    return 0;
  }
  if (action === "stop") {
    const stopped = await stopDaemon(process.env);
    writeOut(stopped ? "Daemon stopped." : "Daemon was not running.");
    return 0;
  }
  if (action === "restart") {
    await stopDaemon(process.env);
    await new Promise((r) => setTimeout(r, 500));
    const pid = await startDaemonProcess(process.env);
    writeOut(`Daemon restarted (supervisor pid ${pid}).`);
    writeOut(formatStatus(await daemonStatus(process.env)));
    return 0;
  }
  if (action === "uninstall") {
    await uninstallDaemon(process.env);
    writeOut("Daemon uninstalled, consent revoked. Journal kept.");
    return 0;
  }
  if (action === "config") {
    const args = parseArgs(rest.slice(1), { value: ["brief-time"] });
    const briefTime = optionalValue(args, "brief-time");
    if (!briefTime || !validBriefTime(briefTime)) throw new UsageError("Use: buddy daemon config --brief-time HH:MM");
    const config = await readPresenceConfig(process.env);
    config.briefTime = briefTime;
    await writePresenceConfig(config, process.env);
    await appendJournal({ action: "daemon config", result: `brief time ${briefTime}` }, process.env);
    writeOut(`Morning brief time set to ${briefTime}.`);
    return 0;
  }
  throw new UsageError(`Unknown daemon action '${action}'. Use install, start, stop, restart, status, config or uninstall.`);
}

async function dispatchTask(rest: readonly string[]): Promise<number> {
  const action = rest[0] ?? "list";
  const tasks = await readTasks(process.env);
  if (action === "list") {
    const open = tasks.filter((t) => !t.done);
    writeOut(open.length === 0 ? "No open tasks." : open.map((t) => `${t.id}  ${t.title}`).join("\n"));
    return 0;
  }
  if (action === "add") {
    const title = rest.slice(1).join(" ").trim();
    if (!title) throw new UsageError("task add requires a title.");
    const id = `t${Date.now().toString(36)}`;
    tasks.push({ id, title, done: false, createdAt: new Date().toISOString() });
    await writeTasks(tasks, process.env);
    await appendJournal({ action: "task add", result: title, proof: id }, process.env);
    writeOut(`Added ${id}: ${title}`);
    return 0;
  }
  if (action === "done") {
    const id = rest[1];
    const task = tasks.find((t) => t.id === id);
    if (!task) throw new UsageError(`No task '${id ?? ""}'.`);
    task.done = true;
    task.doneAt = new Date().toISOString();
    await writeTasks(tasks, process.env);
    await appendJournal({ action: "task done", result: task.title, proof: task.id }, process.env);
    writeOut(`Done: ${task.title}`);
    return 0;
  }
  throw new UsageError(`Unknown task action '${action}'. Use add, list or done.`);
}

async function dispatchMemory(rest: readonly string[]): Promise<number> {
  const action = rest[0] ?? "profile";
  if (action === "profile") { writeOut(await memoryProfile(process.env)); return 0; }
  if (action === "add") {
    const args = parseArgs(rest.slice(1), { value: ["category", "about"] });
    const category = (optionalValue(args, "category") ?? "fact") as MemoryCategory;
    if (!MEMORY_CATEGORIES.includes(category)) throw new UsageError(`Category must be one of: ${MEMORY_CATEGORIES.join(", ")}`);
    const text = args.positionals.join(" ").trim();
    if (!text) throw new UsageError("memory add requires text.");
    const about = optionalValue(args, "about");
    const record = await remember(text, category, about ? `person:${about}` : "cli", process.env);
    writeOut(`Remembered ${formatMemory(record)}`);
    return 0;
  }
  if (action === "list") {
    const args = parseArgs(rest.slice(1), { value: ["category"] });
    const category = optionalValue(args, "category") as MemoryCategory | undefined;
    const items = await listMemories(category, process.env);
    writeOut(items.length === 0 ? "Memory is empty." : items.map(formatMemory).join("\n"));
    return 0;
  }
  if (action === "search") {
    const query = rest.slice(1).join(" ").trim();
    if (!query) throw new UsageError("memory search requires a query.");
    const items = await searchMemories(query, 10, process.env);
    writeOut(items.length === 0 ? "No relevant memory." : items.map(formatMemory).join("\n"));
    return 0;
  }
  if (action === "correct") {
    const id = rest[1]; const text = rest.slice(2).join(" ").trim();
    if (!id || !text) throw new UsageError("Use: buddy memory correct <id> <new text>");
    writeOut(`Corrected ${formatMemory(await correctMemory(id, text, process.env))}`);
    return 0;
  }
  if (action === "forget") {
    const query = rest.slice(1).join(" ").trim();
    if (!query) throw new UsageError("memory forget requires an id or query.");
    writeOut(`Forgotten: ${formatMemory(await forgetMemory(query, process.env))}`);
    return 0;
  }
  if (action === "export") {
    if (rest[1]) { await exportToFile(rest[1], process.env); writeOut(`Memory exported to ${rest[1]}`); }
    else writeOut(await exportMemories(process.env));
    return 0;
  }
  if (action === "import") {
    if (!rest[1]) throw new UsageError("memory import requires a file.");
    writeOut(`Imported ${await importFromFile(rest[1], process.env)} memory record(s).`);
    return 0;
  }
  throw new UsageError(`Unknown memory action '${action}'. Run 'buddy memory --help'.`);
}

async function voiceTurn(file: string | undefined, seconds: number): Promise<string> {
  const audio = file ?? await recordAudio(seconds,
    `${process.env.BUDDY_CONFIG_DIR ?? "/tmp"}/voice-${Date.now()}.wav`, process.env);
  const transcript = await transcribeFile(audio, process.env);
  writeOut(`You: ${transcript}`);
  let answer = await handleVoiceIntent(transcript, process.env);
  if (answer === undefined) {
    let content = "";
    await runPrompt({
      prompt: transcript, maxSteps: 8, json: false,
      onContent: (c) => { content = c; },
    });
    answer = content || "I have no answer.";
  }
  writeOut(`Buddy: ${answer}`);
  await speak(answer.slice(0, 600), {}, process.env).catch((e) => {
    writeErr(`Voice output unavailable: ${e instanceof Error ? e.message : String(e)}`);
  });
  return transcript;
}

async function dispatchVoice(rest: readonly string[]): Promise<number> {
  const action = rest[0] ?? "status";
  if (action === "status") { writeOut(formatVoiceStatus(await voiceStatus(process.env))); return 0; }
  if (action === "stop") {
    writeOut(await stopSpeaking(process.env) ? "Interrupted." : "Buddy was not speaking.");
    return 0;
  }
  if (action === "config") {
    const args = parseArgs(rest.slice(1), { value: ["lang", "voice", "speed", "wake"] });
    const config = await readVoiceConfig(process.env);
    if (optionalValue(args, "lang")) config.lang = optionalValue(args, "lang")!;
    if (optionalValue(args, "voice")) config.voice = optionalValue(args, "voice")!;
    if (optionalValue(args, "wake")) config.wakeWord = optionalValue(args, "wake")!;
    if (optionalValue(args, "speed")) {
      const speed = Number(optionalValue(args, "speed"));
      if (!(speed >= 0.5 && speed <= 2)) throw new UsageError("--speed must be between 0.5 and 2.");
      config.speed = speed;
    }
    await writeVoiceConfig(config, process.env);
    writeOut(formatVoiceStatus(await voiceStatus(process.env)));
    return 0;
  }
  if (action === "chat") {
    const args = parseArgs(rest.slice(1), { value: ["turns", "seconds", "file"] });
    const turns = Number(optionalValue(args, "turns") ?? 1);
    const seconds = Number(optionalValue(args, "seconds") ?? 6);
    for (let i = 0; i < turns; i++) {
      await voiceTurn(optionalValue(args, "file"), seconds);
    }
    return 0;
  }
  if (action === "wake") {
    const args = parseArgs(rest.slice(1), { value: ["seconds", "file"] });
    const config = await readVoiceConfig(process.env);
    const seconds = Number(optionalValue(args, "seconds") ?? 4);
    const audio = optionalValue(args, "file") ??
      await recordAudio(seconds, `${process.env.BUDDY_CONFIG_DIR ?? "/tmp"}/wake-${Date.now()}.wav`, process.env);
    const transcript = await transcribeFile(audio, process.env);
    writeOut(`Heard: ${transcript}`);
    if (!wakeWordHeard(transcript, config.wakeWord)) {
      writeOut(`Wake word "${config.wakeWord}" not heard.`);
      return 3;
    }
    writeOut(`Wake word heard. Listening for your request…`);
    await voiceTurn(undefined, 6);
    return 0;
  }
  throw new UsageError(`Unknown voice action '${action}'. Run 'buddy voice --help'.`);
}

async function dispatchConnectors(command: string, rest: readonly string[]): Promise<number> {
  const action = rest[0] ?? "list";
  if (command === "connector") {
    if (action === "list" || action === "status") { writeOut(await connectorStatus(process.env)); return 0; }
    if (action === "connect") {
      const id = rest[1] as ConnectorId;
      const args = parseArgs(rest.slice(2), { boolean: ["yes"], value: ["base-url", "token-env"] });
      const tokenEnv = optionalValue(args, "token-env");
      const state = await connectConnector(id, {
        yes: args.switches.has("yes"),
        ...(optionalValue(args, "base-url") ? { baseUrl: optionalValue(args, "base-url") } : {}),
        ...(tokenEnv && process.env[tokenEnv] ? { token: process.env[tokenEnv] } : {}),
      }, process.env);
      writeOut(`Connected ${id} (${state.baseUrl}). Revoke: buddy connector disconnect ${id}`);
      return 0;
    }
    if (action === "disconnect") {
      await disconnectConnector(rest[1] as ConnectorId, process.env);
      writeOut(`Disconnected ${rest[1]}. Consent revoked, token removed.`);
      return 0;
    }
    throw new UsageError("Use: buddy connector list|connect|disconnect");
  }
  if (command === "mail") {
    if (action === "list") {
      const args = parseArgs(rest.slice(1), { value: ["max"] });
      writeOut(await mailList(Number(optionalValue(args, "max") ?? 10), process.env));
      return 0;
    }
    if (action === "draft") {
      const args = parseArgs(rest.slice(1), { value: ["to", "subject", "body"] });
      writeOut(await mailDraft({
        to: optionalValue(args, "to") ?? "", subject: optionalValue(args, "subject") ?? "",
        body: optionalValue(args, "body") ?? "",
      }, process.env));
      return 0;
    }
    if (action === "send-draft") {
      const args = parseArgs(rest.slice(1), { boolean: ["yes"] });
      writeOut(await mailSendDraft(args.positionals[0] ?? "", args.switches.has("yes"), process.env));
      return 0;
    }
    throw new UsageError("Use: buddy mail list|draft|send-draft");
  }
  if (command === "calendar") {
    if (action === "list") { writeOut(await calendarList(process.env)); return 0; }
    if (action === "slot") {
      const args = parseArgs(rest.slice(1), { value: ["minutes"] });
      writeOut(await calendarFindSlot(Number(optionalValue(args, "minutes") ?? 60), process.env));
      return 0;
    }
    if (action === "add") {
      const args = parseArgs(rest.slice(1), { value: ["title", "start", "end"] });
      writeOut(await calendarAdd({
        title: optionalValue(args, "title") ?? "", start: optionalValue(args, "start") ?? "",
        end: optionalValue(args, "end") ?? "",
      }, process.env));
      return 0;
    }
    throw new UsageError("Use: buddy calendar list|slot|add");
  }
  if (command === "tasks-remote") { writeOut(await remoteTasks(process.env)); return 0; }
  if (command === "github") {
    if (action === "issues") { writeOut(await githubIssues(rest[1] ?? "", process.env)); return 0; }
    if (action === "pr") {
      const args = parseArgs(rest.slice(1), { value: ["repo", "title", "head", "base", "body"] });
      writeOut(await githubCreatePr({
        repo: optionalValue(args, "repo") ?? "", title: optionalValue(args, "title") ?? "",
        head: optionalValue(args, "head") ?? "", base: optionalValue(args, "base") ?? "main",
        body: optionalValue(args, "body") ?? "",
      }, process.env));
      return 0;
    }
    throw new UsageError("Use: buddy github issues|pr");
  }
  if (command === "web") {
    if (action === "fetch") { writeOut(await webFetch(rest[1] ?? "", process.env)); return 0; }
    if (action === "shot") {
      const args = parseArgs(rest.slice(1), { value: ["out"] });
      writeOut(await webScreenshot(args.positionals[0] ?? "", optionalValue(args, "out") ?? "buddy-shot.png", process.env));
      return 0;
    }
    throw new UsageError("Use: buddy web fetch|shot");
  }
  throw new UsageError(`Unknown command '${command}'.`);
}

async function dispatchMission(rest: readonly string[]): Promise<number> {
  const action = rest[0] ?? "list";
  if (action === "list") { writeOut(formatMissionList(await readMissions(process.env))); return 0; }
  if (action === "plan") {
    const steps: string[] = [];
    const positional: string[] = [];
    let sequential = false, budgetMinutes: number | undefined, budgetSteps: number | undefined;
    for (let i = 1; i < rest.length; i++) {
      const token = rest[i]!;
      if (token === "--step") steps.push(rest[++i] ?? "");
      else if (token === "--sequential") sequential = true;
      else if (token === "--budget-minutes") budgetMinutes = Number(rest[++i]);
      else if (token === "--budget-steps") budgetSteps = Number(rest[++i]);
      else positional.push(token);
    }
    const goal = positional.join(" ").trim();
    if (!goal) throw new UsageError("mission plan requires a goal.");
    const mission = await planMission(goal, steps, {
      sequential,
      ...(budgetMinutes ? { budgetMinutes } : {}),
      ...(budgetSteps ? { budgetSteps } : {}),
    }, process.env);
    writeOut(missionReport(mission));
    writeOut(`Run it: buddy mission run ${mission.id} [--background]`);
    return 0;
  }
  if (action === "show" || action === "report") {
    writeOut(missionReport(await getMission(rest[1] ?? "", process.env)));
    return 0;
  }
  if (action === "run" || action === "resume") {
    const id = rest[1] ?? "";
    if (rest.includes("--background")) {
      const pid = await runMissionBackground(id, process.env);
      writeOut(`Mission ${id} running in background (worker pid ${pid}). Check: buddy mission show ${id}`);
      return 0;
    }
    const mission = await runMission(id, process.env);
    writeOut(mission.report ?? missionReport(mission));
    return mission.status === "done" ? 0 : 1;
  }
  if (action === "worker") {
    const mission = await runMission(rest[1] ?? "", process.env);
    return mission.status === "done" ? 0 : 1;
  }
  throw new UsageError(`Unknown mission action '${action}'. Run 'buddy mission --help'.`);
}

async function dispatchCompanion(command: string, rest: readonly string[]): Promise<number> {
  const action = rest[0] ?? "devices";
  if (command === "approval") {
    if (action === "request") {
      const approval = await requestApproval(rest.slice(1).join(" ").trim(), process.env);
      writeOut(`Approval requested: ${approval.id} — ${approval.action}. Decide it from your phone.`);
      return 0;
    }
    const state = await readCompanion(process.env);
    writeOut(state.approvals.length === 0 ? "No approvals." :
      state.approvals.map((a) => `${a.id} [${a.status}] ${a.action}`).join("\n"));
    return 0;
  }
  if (action === "pair") {
    const code = await createPairingCode(process.env);
    writeOut(`Pairing code (valid 10 minutes): ${code}`);
    writeOut("Open the companion on your phone and enter this code.");
    return 0;
  }
  if (action === "serve") {
    const args = parseArgs(rest.slice(1), { value: ["port", "host", "cert", "key"] });
    const port = Number(optionalValue(args, "port") ?? 9940);
    const host = optionalValue(args, "host") ?? "127.0.0.1";
    await serveCompanion({
      port, host,
      ...(optionalValue(args, "cert") ? { certPath: optionalValue(args, "cert") } : {}),
      ...(optionalValue(args, "key") ? { keyPath: optionalValue(args, "key") } : {}),
    }, process.env);
    writeOut(`Buddy companion listening on ${optionalValue(args, "cert") ? "https" : "http"}://${host}:${port}`);
    if (!optionalValue(args, "cert") && host !== "127.0.0.1") {
      writeErr("Warning: plain HTTP on a network address. Use --cert/--key for encryption in transit.");
    }
    await new Promise(() => undefined);
    return 0;
  }
  if (action === "devices") {
    const state = await readCompanion(process.env);
    writeOut(state.devices.length === 0 ? "No paired devices. Run: buddy companion pair" :
      state.devices.map((d) => `${d.id}  ${d.name}  paired ${d.pairedAt}${d.revoked ? "  REVOKED" : ""}`).join("\n"));
    return 0;
  }
  if (action === "revoke") {
    await revokeDevice(rest[1] ?? "", process.env);
    writeOut(`Device revoked: ${rest[1]}`);
    return 0;
  }
  if (action === "notify") {
    const type = rest[1] as "result" | "decision" | "alert";
    const sent = await notify(type, rest.slice(2).join(" "), process.env);
    writeOut(sent ? "Notification queued." : `Notifications of type ${type} are disabled.`);
    return 0;
  }
  throw new UsageError(`Unknown companion action '${action}'. Run 'buddy companion --help'.`);
}

async function dispatchInitiative(rest: readonly string[]): Promise<number> {
  const action = rest[0] ?? "list";
  if (action === "scan") {
    const result = await scanInitiatives(process.env);
    writeOut(result.suppressed ? `Quiet: ${result.suppressed}. Zero initiatives.` : formatInitiatives(result.initiatives));
    return 0;
  }
  if (action === "list") {
    const state = await readInitiative(process.env);
    writeOut(formatInitiatives(state.initiatives.slice(-20)));
    return 0;
  }
  if (action === "stats") {
    writeOut(initiativeStats(await readInitiative(process.env)));
    return 0;
  }
  if (action === "rate") {
    const rating = rest[2];
    if (rating !== "useful" && rating !== "useless") throw new UsageError("Use: buddy initiative rate <id> useful|useless");
    const initiative = await rateInitiative(rest[1] ?? "", rating, process.env);
    writeOut(`Rated ${initiative.id}: ${rating}`);
    return 0;
  }
  if (action === "config") {
    const args = parseArgs(rest.slice(1), { value: ["checkins", "quiet", "level", "avoid", "mode"] });
    const state = await readInitiative(process.env);
    if (optionalValue(args, "checkins")) state.config.checkins = optionalValue(args, "checkins")!.split(",");
    if (optionalValue(args, "quiet")) {
      const [start, end] = optionalValue(args, "quiet")!.split("-");
      if (start) state.config.quietStart = start;
      if (end) state.config.quietEnd = end;
    }
    const level = optionalValue(args, "level");
    if (level === "less" || level === "normal" || level === "more") state.config.level = level;
    if (optionalValue(args, "avoid")) state.config.avoid.push(optionalValue(args, "avoid")!);
    const mode = optionalValue(args, "mode");
    if (mode) {
      const [topic, value] = mode.split("=");
      if (topic && (value === "propose" || value === "act")) state.config.modes[topic] = value;
    }
    await writeInitiative(state, process.env);
    writeOut(initiativeStats(state));
    return 0;
  }
  throw new UsageError(`Unknown initiative action '${action}'. Run 'buddy initiative --help'.`);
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
  for (const notice of config.migrationNotices ?? []) writeErr(notice);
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

// Piping Buddy into head/grep must not crash it with an unhandled EPIPE.
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});

void main().then((code) => {
  process.exitCode = code;
});
