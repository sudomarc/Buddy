import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { appendFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { configDir } from "./config/paths.js";
import { collectAnalyzeSnapshot, proposalsForSnapshot } from "./analyze.js";

/**
 * Palier 1 — Presence.
 *
 * Buddy as a permanent presence: a user daemon (systemd user service when
 * available, supervised detached process otherwise), a readable action
 * journal, a morning brief at a configured time, and one clear consent at
 * install that can be revoked in one command.
 */

export interface PresenceConfig {
  consent: "granted" | "revoked" | "never";
  consentAt?: string;
  briefTime: string; // HH:MM local
  installedAt?: string;
  mode?: "systemd" | "process";
  lastBriefDate?: string;
}

export interface JournalEntry {
  at: string;
  action: string;
  result: string;
  proof?: string;
}

export interface TaskItem {
  id: string;
  title: string;
  done: boolean;
  createdAt: string;
  doneAt?: string;
}

const DEFAULT_CONFIG: PresenceConfig = { consent: "never", briefTime: "07:30" };

export function presenceConfigPath(env = process.env): string {
  return join(configDir(env), "presence.json");
}
export function journalPath(env = process.env): string {
  return join(configDir(env), "journal.jsonl");
}
export function tasksPath(env = process.env): string {
  return join(configDir(env), "tasks.json");
}
function pidPath(env = process.env): string {
  return join(configDir(env), "daemon.pid");
}
function heartbeatPath(env = process.env): string {
  return join(configDir(env), "daemon-heartbeat.json");
}
function stopFlagPath(env = process.env): string {
  return join(configDir(env), "daemon.stop");
}
export function systemdUnitPath(env = process.env): string {
  const xdg = env.XDG_CONFIG_HOME?.trim();
  const base = xdg ? xdg : join(env.HOME?.trim() || homedir(), ".config");
  return join(base, "systemd", "user", "buddy.service");
}

export async function readPresenceConfig(env = process.env): Promise<PresenceConfig> {
  try {
    const raw = JSON.parse(await readFile(presenceConfigPath(env), "utf8")) as Partial<PresenceConfig>;
    return { ...DEFAULT_CONFIG, ...raw };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export async function writePresenceConfig(config: PresenceConfig, env = process.env): Promise<void> {
  await mkdir(configDir(env), { recursive: true });
  await writeFile(presenceConfigPath(env), JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
}

export async function appendJournal(entry: Omit<JournalEntry, "at">, env = process.env): Promise<void> {
  await mkdir(configDir(env), { recursive: true });
  const full: JournalEntry = { at: new Date().toISOString(), ...entry };
  await appendFile(journalPath(env), JSON.stringify(full) + "\n", { mode: 0o600 });
}

export async function readJournal(limit = 20, env = process.env): Promise<JournalEntry[]> {
  try {
    const lines = (await readFile(journalPath(env), "utf8")).trim().split("\n").filter(Boolean);
    return lines.slice(-limit).map((line) => JSON.parse(line) as JournalEntry);
  } catch {
    return [];
  }
}

export async function readTasks(env = process.env): Promise<TaskItem[]> {
  try {
    const raw = JSON.parse(await readFile(tasksPath(env), "utf8")) as TaskItem[];
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export async function writeTasks(tasks: TaskItem[], env = process.env): Promise<void> {
  await mkdir(configDir(env), { recursive: true });
  await writeFile(tasksPath(env), JSON.stringify(tasks, null, 2) + "\n", { mode: 0o600 });
}

export function validBriefTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function nextBriefAt(briefTime: string, now = new Date()): Date {
  const [h = 7, m = 30] = briefTime.split(":").map(Number);
  const next = new Date(now);
  next.setHours(h, m, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next;
}

export function briefDue(config: PresenceConfig, now = new Date()): boolean {
  const [h = 7, m = 30] = config.briefTime.split(":").map(Number);
  const due = new Date(now);
  due.setHours(h, m, 0, 0);
  const today = now.toISOString().slice(0, 10);
  return now.getTime() >= due.getTime() && config.lastBriefDate !== today;
}

/** Command line that re-invokes this Buddy executable (SEA binary or node+script). */
export function selfCommand(args: string[]): { command: string; args: string[] } {
  const exe = process.execPath;
  const script = process.argv[1];
  if (!script || basename(exe).toLowerCase().includes("buddy")) {
    return { command: exe, args };
  }
  return { command: exe, args: [script, ...args] };
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export interface DaemonStatus {
  installed: boolean;
  consent: PresenceConfig["consent"];
  mode: "systemd" | "process" | "none";
  running: boolean;
  supervisorPid?: number;
  workerPid?: number;
  lastHeartbeat?: string;
  heartbeatAgeSeconds?: number;
  briefTime: string;
  nextBrief: string;
  lastBriefDate?: string;
  journal: string;
}

export async function daemonStatus(env = process.env): Promise<DaemonStatus> {
  const config = await readPresenceConfig(env);
  let supervisorPid: number | undefined;
  let workerPid: number | undefined;
  let lastHeartbeat: string | undefined;
  try {
    supervisorPid = Number((await readFile(pidPath(env), "utf8")).trim()) || undefined;
  } catch { /* not running */ }
  try {
    const hb = JSON.parse(await readFile(heartbeatPath(env), "utf8")) as { at: string; workerPid: number };
    lastHeartbeat = hb.at;
    workerPid = hb.workerPid;
  } catch { /* no heartbeat yet */ }
  const running = supervisorPid !== undefined && pidAlive(supervisorPid);
  return {
    installed: config.consent === "granted",
    consent: config.consent,
    mode: config.mode ?? "none",
    running,
    ...(supervisorPid ? { supervisorPid } : {}),
    ...(workerPid ? { workerPid } : {}),
    ...(lastHeartbeat ? { lastHeartbeat } : {}),
    ...(lastHeartbeat
      ? { heartbeatAgeSeconds: Math.max(0, Math.round((Date.now() - Date.parse(lastHeartbeat)) / 1000)) }
      : {}),
    briefTime: config.briefTime,
    nextBrief: nextBriefAt(config.briefTime).toISOString(),
    ...(config.lastBriefDate ? { lastBriefDate: config.lastBriefDate } : {}),
    journal: journalPath(env),
  };
}

export function formatStatus(status: DaemonStatus): string {
  return [
    `Daemon: ${status.running ? "running" : "stopped"} (mode: ${status.mode}, consent: ${status.consent})`,
    ...(status.supervisorPid ? [`Supervisor pid: ${status.supervisorPid}`] : []),
    ...(status.workerPid ? [`Worker pid: ${status.workerPid}`] : []),
    ...(status.lastHeartbeat
      ? [`Last activity: ${status.lastHeartbeat} (${status.heartbeatAgeSeconds}s ago)`]
      : ["Last activity: never"]),
    `Morning brief: ${status.briefTime} daily, next ${status.nextBrief}`,
    ...(status.lastBriefDate ? [`Last brief: ${status.lastBriefDate}`] : []),
    `Journal: ${status.journal}`,
  ].join("\n");
}

function systemdAvailable(env = process.env): boolean {
  if (env.BUDDY_NO_SYSTEMD === "1") return false;
  const r = spawnSync("systemctl", ["--user", "show-environment"], { encoding: "utf8", timeout: 5000 });
  return r.status === 0;
}

export function systemdUnitContent(): string {
  const self = selfCommand(["daemon", "run"]);
  const exec = [self.command, ...self.args].map((p) => (p.includes(" ") ? `"${p}"` : p)).join(" ");
  return `[Unit]
Description=BUDDY personal agent presence daemon
After=default.target

[Service]
Type=simple
ExecStart=${exec}
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
`;
}

export async function installDaemon(
  options: { yes: boolean; briefTime?: string },
  env = process.env,
): Promise<{ mode: "systemd" | "process"; status: DaemonStatus }> {
  if (options.briefTime !== undefined && !validBriefTime(options.briefTime)) {
    throw new Error(`Invalid brief time '${options.briefTime}'. Use HH:MM, for example 07:30.`);
  }
  if (!options.yes) {
    throw new Error(
      "Consent required. Installing the daemon means Buddy runs in the background, " +
      "keeps a journal of its actions, and prepares your morning brief. " +
      "Revoke anytime with 'buddy daemon uninstall'. Confirm with: buddy daemon install --yes",
    );
  }
  const config = await readPresenceConfig(env);
  config.consent = "granted";
  config.consentAt = new Date().toISOString();
  config.installedAt = config.consentAt;
  if (options.briefTime) config.briefTime = options.briefTime;

  await rm(stopFlagPath(env), { force: true });
  if (systemdAvailable(env)) {
    const unit = systemdUnitPath(env);
    await mkdir(join(unit, ".."), { recursive: true });
    await writeFile(unit, systemdUnitContent());
    spawnSync("systemctl", ["--user", "daemon-reload"], { encoding: "utf8", timeout: 10000 });
    const enable = spawnSync("systemctl", ["--user", "enable", "--now", "buddy.service"], {
      encoding: "utf8", timeout: 15000,
    });
    if (enable.status === 0) {
      config.mode = "systemd";
      await writePresenceConfig(config, env);
      await appendJournal({ action: "daemon install", result: "systemd user service enabled", proof: unit }, env);
      return { mode: "systemd", status: await daemonStatus(env) };
    }
    // Fall through to supervised process mode; the unit file stays for later.
  }
  config.mode = "process";
  await writePresenceConfig(config, env);
  await startDaemonProcess(env);
  await appendJournal({ action: "daemon install", result: "supervised process started", proof: pidPath(env) }, env);
  return { mode: "process", status: await daemonStatus(env) };
}

export async function startDaemonProcess(env = process.env): Promise<number> {
  const status = await daemonStatus(env);
  if (status.running && status.supervisorPid) return status.supervisorPid;
  await rm(stopFlagPath(env), { force: true });
  const self = selfCommand(["daemon", "run"]);
  const child = spawn(self.command, self.args, {
    detached: true,
    stdio: "ignore",
    env: { ...env },
  });
  child.unref();
  if (!child.pid) throw new Error("Failed to start the Buddy daemon.");
  await mkdir(configDir(env), { recursive: true });
  await writeFile(pidPath(env), String(child.pid) + "\n");
  // Wait briefly for the first heartbeat so status is truthful right away.
  for (let i = 0; i < 25; i++) {
    if (existsSync(heartbeatPath(env))) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  return child.pid;
}

export async function stopDaemon(env = process.env): Promise<boolean> {
  const config = await readPresenceConfig(env);
  await mkdir(configDir(env), { recursive: true });
  await writeFile(stopFlagPath(env), new Date().toISOString() + "\n");
  let stopped = false;
  if (config.mode === "systemd") {
    const r = spawnSync("systemctl", ["--user", "stop", "buddy.service"], { encoding: "utf8", timeout: 15000 });
    stopped = r.status === 0;
  }
  const status = await daemonStatus(env);
  if (status.supervisorPid && pidAlive(status.supervisorPid)) {
    try { process.kill(status.supervisorPid, "SIGTERM"); stopped = true; } catch { /* already gone */ }
  }
  await rm(pidPath(env), { force: true });
  await rm(heartbeatPath(env), { force: true });
  if (stopped) await appendJournal({ action: "daemon stop", result: "stopped" }, env);
  return stopped;
}

export async function uninstallDaemon(env = process.env): Promise<void> {
  await stopDaemon(env);
  const config = await readPresenceConfig(env);
  if (config.mode === "systemd") {
    spawnSync("systemctl", ["--user", "disable", "buddy.service"], { encoding: "utf8", timeout: 15000 });
    await rm(systemdUnitPath(env), { force: true });
    spawnSync("systemctl", ["--user", "daemon-reload"], { encoding: "utf8", timeout: 10000 });
  }
  config.consent = "revoked";
  config.mode = undefined;
  await writePresenceConfig(config, env);
  await appendJournal({ action: "daemon uninstall", result: "consent revoked, daemon removed, journal kept" }, env);
}

export async function generateBrief(env = process.env): Promise<string> {
  const config = await readPresenceConfig(env);
  const tasks = (await readTasks(env)).filter((t) => !t.done);
  const journal = await readJournal(5, env);
  const snapshot = await collectAnalyzeSnapshot(env).catch(() => undefined);
  const proposals = snapshot ? proposalsForSnapshot(snapshot) : [];
  const firstAction = tasks[0]
    ? `Start with your task: ${tasks[0].title} (5 minutes is enough to begin).`
    : proposals[0]
      ? `Start here: ${proposals[0].action}`
      : "Nothing urgent. Pick one small thing and do it for 5 minutes.";
  const lines = [
    `BUDDY brief — ${new Date().toLocaleDateString("en-CA")}`,
    "",
    tasks.length > 0
      ? `Open tasks (${tasks.length}):\n${tasks.slice(0, 5).map((t) => `  - ${t.title}`).join("\n")}`
      : "Open tasks: none. Add one with 'buddy task add <title>'.",
    "",
    snapshot
      ? `Computer: ${Math.round((snapshot.diskFreeBytes ?? 0) / 1024 / 1024)} MiB disk free, ` +
        `${snapshot.failedUserServices.length} failed user service(s), ` +
        `${snapshot.dirtyRepositories.length} repositor${snapshot.dirtyRepositories.length === 1 ? "y" : "ies"} with uncommitted changes.`
      : "Computer: analysis unavailable.",
    ...(proposals.length > 0 ? ["", "Proposals:", ...proposals.map((p) => `  - ${p.finding} -> ${p.action}`)] : []),
    "",
    journal.length > 0
      ? `Recent activity:\n${journal.map((j) => `  - ${j.at} ${j.action}: ${j.result}`).join("\n")}`
      : "Recent activity: none yet.",
    "",
    `First small action: ${firstAction}`,
    `Next brief: ${nextBriefAt(config.briefTime).toISOString()} (${config.briefTime} daily)`,
  ];
  const brief = lines.join("\n");
  const briefsDir = join(configDir(env), "briefs");
  await mkdir(briefsDir, { recursive: true });
  const file = join(briefsDir, `${new Date().toISOString().slice(0, 10)}.txt`);
  await writeFile(file, brief + "\n");
  config.lastBriefDate = new Date().toISOString().slice(0, 10);
  await writePresenceConfig(config, env);
  await appendJournal({ action: "morning brief", result: "generated", proof: file }, env);
  return brief;
}

function notify(title: string, body: string): void {
  try {
    spawnSync("notify-send", [title, body], { timeout: 3000, stdio: "ignore" });
  } catch { /* desktop notification is best effort */ }
}

/** Worker loop: heartbeat + scheduled brief. Runs inside the supervisor. */
export async function runDaemonWorker(env = process.env): Promise<number> {
  const tickMs = Number(env.BUDDY_DAEMON_TICK_MS ?? 5000);
  await mkdir(configDir(env), { recursive: true });
  await appendJournal({ action: "daemon worker", result: `started (pid ${process.pid})` }, env);
  // Survive restarts: missions left running by a crash resume here.
  try {
    const { readMissions, runMission } = await import("./missions.js");
    for (const mission of await readMissions(env)) {
      if (mission.status === "running") {
        await appendJournal({ action: "mission resume", result: mission.id, proof: mission.id }, env);
        void runMission(mission.id, env).catch(() => undefined);
      }
    }
  } catch { /* missions are optional */ }
  let stopping = false;
  process.on("SIGTERM", () => { stopping = true; });
  process.on("SIGINT", () => { stopping = true; });
  while (!stopping && !existsSync(stopFlagPath(env))) {
    await writeFile(
      heartbeatPath(env),
      JSON.stringify({ at: new Date().toISOString(), workerPid: process.pid }) + "\n",
    );
    const config = await readPresenceConfig(env);
    try {
      const { checkinDue, readInitiative, scanInitiatives } = await import("./initiative.js");
      const initiative = await readInitiative(env);
      if (config.consent === "granted" && checkinDue(initiative.config)) {
        await scanInitiatives(env);
      }
    } catch { /* initiative is optional */ }
    if (config.consent === "granted" && briefDue(config)) {
      const brief = await generateBrief(env);
      notify("BUDDY morning brief", brief.split("\n").find((l) => l.startsWith("First small action")) ?? "Your brief is ready.");
    }
    await new Promise((r) => setTimeout(r, tickMs));
  }
  await appendJournal({ action: "daemon worker", result: "stopped cleanly" }, env);
  return 0;
}

/** Supervisor: respawns the worker after a crash until explicitly stopped. */
export async function runDaemon(env = process.env): Promise<number> {
  await mkdir(configDir(env), { recursive: true });
  await writeFile(pidPath(env), String(process.pid) + "\n");
  await appendJournal({ action: "daemon supervisor", result: `started (pid ${process.pid})` }, env);
  let stopping = false;
  let worker: ChildProcess | undefined;
  const stop = () => {
    stopping = true;
    worker?.kill("SIGTERM");
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  while (!stopping && !existsSync(stopFlagPath(env))) {
    const self = selfCommand(["daemon", "worker"]);
    worker = spawn(self.command, self.args, { stdio: "ignore", env: { ...env } });
    const exitCode = await new Promise<number | null>((resolve) => {
      worker?.once("exit", (code) => resolve(code));
      worker?.once("error", () => resolve(null));
    });
    if (stopping || existsSync(stopFlagPath(env))) break;
    await appendJournal({
      action: "daemon worker",
      result: `exited (code ${exitCode ?? "signal"}), restarting in 2s`,
    }, env);
    await new Promise((r) => setTimeout(r, 2000));
  }
  await rm(pidPath(env), { force: true });
  await appendJournal({ action: "daemon supervisor", result: "stopped cleanly" }, env);
  return 0;
}
