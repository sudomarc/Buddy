import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { configDir } from "./config/paths.js";
import { appendJournal, daemonStatus, readTasks } from "./presence.js";
import { listMemories } from "./memory.js";
import { collectAnalyzeSnapshot, proposalsForSnapshot } from "./analyze.js";
import { notify, requestApproval } from "./companion.js";

/**
 * Palier 7 — Framed initiative.
 *
 * Buddy notices what changed and proposes or acts, inside the frame the
 * user set: scheduled check-ins, quiet hours (zero initiatives then),
 * per-topic mode (act-and-report vs propose-and-wait), avoid list,
 * more/less dial, dedupe so it never spams, and honest measurement of
 * how many initiatives the user judged useful.
 */

export type InitiativeMode = "propose" | "act";

export interface InitiativeConfig {
  checkins: string[]; // HH:MM local
  quietStart: string;
  quietEnd: string;
  level: "less" | "normal" | "more";
  avoid: string[];
  modes: Record<string, InitiativeMode>;
  lastCheckin?: string;
}

export interface Initiative {
  id: string;
  topic: string;
  text: string;
  mode: InitiativeMode;
  at: string;
  rating?: "useful" | "useless";
  acted?: boolean;
}

const DEFAULTS: InitiativeConfig = {
  checkins: ["07:30", "13:00", "19:00"],
  quietStart: "22:30",
  quietEnd: "07:00",
  level: "normal",
  avoid: [],
  modes: {},
};

interface InitiativeState {
  config: InitiativeConfig;
  initiatives: Initiative[];
}

export function initiativePath(env = process.env): string {
  return join(configDir(env), "initiative.json");
}

export async function readInitiative(env = process.env): Promise<InitiativeState> {
  try {
    const raw = JSON.parse(await readFile(initiativePath(env), "utf8")) as Partial<InitiativeState>;
    return {
      config: { ...DEFAULTS, ...(raw.config ?? {}) },
      initiatives: raw.initiatives ?? [],
    };
  } catch {
    return { config: structuredClone(DEFAULTS), initiatives: [] };
  }
}

export async function writeInitiative(state: InitiativeState, env = process.env): Promise<void> {
  await mkdir(configDir(env), { recursive: true });
  await writeFile(initiativePath(env), JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
}

function minutesOf(hhmm: string): number {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function inQuietHours(config: InitiativeConfig, now = new Date()): boolean {
  const current = now.getHours() * 60 + now.getMinutes();
  const start = minutesOf(config.quietStart);
  const end = minutesOf(config.quietEnd);
  return start <= end
    ? current >= start && current < end
    : current >= start || current < end;
}

export function checkinDue(config: InitiativeConfig, now = new Date()): boolean {
  const key = `${now.toISOString().slice(0, 10)} ${now.toTimeString().slice(0, 5)}`;
  return config.checkins.includes(now.toTimeString().slice(0, 5)) && config.lastCheckin !== key;
}

interface Candidate { topic: string; text: string }

async function detectCandidates(env: NodeJS.ProcessEnv): Promise<Candidate[]> {
  const candidates: Candidate[] = [];
  const tasks = (await readTasks(env)).filter((t) => !t.done);
  if (tasks.length > 0) {
    const oldest = tasks.sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]!;
    const ageDays = Math.floor((Date.now() - Date.parse(oldest.createdAt)) / 86_400_000);
    candidates.push({
      topic: "tasks",
      text: ageDays >= 1
        ? `Task "${oldest.title}" has been open ${ageDays} day(s). Five minutes now?`
        : `Open task: "${oldest.title}". Five minutes now?`,
    });
  }
  const status = await daemonStatus(env);
  if (status.consent === "granted" && !status.running) {
    candidates.push({ topic: "daemon", text: "Your Buddy daemon is stopped. Restart it?" });
  }
  const goals = await listMemories("goal", env).catch(() => []);
  if (goals.length > 0) {
    candidates.push({ topic: "goals", text: `Goal check: ${goals[0]!.content}. What is today's smallest step?` });
  }
  const snapshot = await collectAnalyzeSnapshot(env).catch(() => undefined);
  if (snapshot) {
    for (const proposal of proposalsForSnapshot(snapshot)) {
      candidates.push({ topic: "computer", text: `${proposal.finding} -> ${proposal.action}` });
    }
  }
  return candidates;
}

export async function scanInitiatives(
  env = process.env,
  now = new Date(),
): Promise<{ initiatives: Initiative[]; suppressed?: string }> {
  const state = await readInitiative(env);
  const { config } = state;
  if (inQuietHours(config, now)) {
    return { initiatives: [], suppressed: `quiet hours ${config.quietStart}–${config.quietEnd}` };
  }
  const limit = config.level === "less" ? 1 : config.level === "more" ? 5 : 3;
  const recentTexts = new Set(
    state.initiatives
      .filter((i) => Date.now() - Date.parse(i.at) < 24 * 3600_000)
      .map((i) => i.text),
  );
  const candidates = (await detectCandidates(env))
    .filter((c) => !config.avoid.includes(c.topic))
    .filter((c) => !recentTexts.has(c.text))
    .slice(0, limit);

  const created: Initiative[] = [];
  for (const candidate of candidates) {
    const mode = config.modes[candidate.topic] ?? "propose";
    const initiative: Initiative = {
      id: `init-${Date.now().toString(36)}${created.length}`,
      topic: candidate.topic,
      text: candidate.text,
      mode,
      at: now.toISOString(),
    };
    if (mode === "act") {
      // Act-and-report only for safe local actions: notify + journal.
      initiative.acted = true;
      await notify("alert", candidate.text, env);
    } else {
      await requestApproval(`Initiative (${candidate.topic}): ${candidate.text}`, env).catch(() => undefined);
    }
    state.initiatives.push(initiative);
    created.push(initiative);
    await appendJournal({
      action: `initiative ${candidate.topic}`,
      result: `${mode}: ${candidate.text}`,
      proof: initiative.id,
    }, env);
  }
  config.lastCheckin = `${now.toISOString().slice(0, 10)} ${now.toTimeString().slice(0, 5)}`;
  await writeInitiative(state, env);
  return { initiatives: created };
}

export async function rateInitiative(
  id: string, rating: "useful" | "useless", env = process.env,
): Promise<Initiative> {
  const state = await readInitiative(env);
  const initiative = state.initiatives.find((i) => i.id === id);
  if (!initiative) throw new Error(`No initiative '${id}'.`);
  initiative.rating = rating;
  await writeInitiative(state, env);
  await appendJournal({ action: "initiative rated", result: `${id}: ${rating}` }, env);
  return initiative;
}

export function initiativeStats(state: InitiativeState): string {
  const rated = state.initiatives.filter((i) => i.rating);
  const useful = rated.filter((i) => i.rating === "useful").length;
  const ratio = rated.length > 0 ? `${useful}/${rated.length} useful (${Math.round(useful / rated.length * 100)}%, target ≥ 67%)` : "none rated yet";
  return [
    `Check-ins: ${state.config.checkins.join(", ")} · quiet ${state.config.quietStart}–${state.config.quietEnd} · level ${state.config.level}`,
    `Avoid: ${state.config.avoid.join(", ") || "nothing"}`,
    `Modes: ${Object.entries(state.config.modes).map(([k, v]) => `${k}=${v}`).join(", ") || "all propose"}`,
    `Initiatives: ${state.initiatives.length} total, ${ratio}`,
  ].join("\n");
}

export function formatInitiatives(initiatives: Initiative[]): string {
  if (initiatives.length === 0) return "No new initiative. Buddy stays quiet.";
  return initiatives.map((i) =>
    `${i.id} [${i.topic}/${i.mode}] ${i.text}${i.rating ? ` (${i.rating})` : ""}`,
  ).join("\n");
}
