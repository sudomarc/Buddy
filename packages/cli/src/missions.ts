import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { configDir } from "./config/paths.js";
import { appendJournal, generateBrief, selfCommand } from "./presence.js";
import { isCatastrophicShellCommand } from "./autonomy.js";
import { collectAnalyzeSnapshot, formatAnalyzeReport, proposalsForSnapshot } from "./analyze.js";
import { searchMemories, formatMemory } from "./memory.js";

/**
 * Palier 5 — Background autonomy.
 *
 * A mission is planned before it runs: steps, dependencies and success
 * criteria written down first. Execution checkpoints state after every
 * step, runs independent steps in parallel, respects a time/step budget,
 * survives a daemon or process restart (resume), reports blockers and
 * continues the rest, and ends with an honest verified/failed/blocked
 * report backed by proofs (exit codes, output hashes), never by claims.
 */

export type StepKind = "shell" | "prompt" | "brief" | "analyze" | "memory";
export type StepStatus = "pending" | "running" | "verified" | "failed" | "blocked" | "skipped";

export interface MissionStep {
  id: string;
  title: string;
  kind: StepKind;
  input: string;
  dependsOn: string[];
  criterion: string;
  status: StepStatus;
  proof?: string;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface Mission {
  id: string;
  goal: string;
  steps: MissionStep[];
  budgetMinutes: number;
  budgetSteps: number;
  status: "planned" | "running" | "done" | "failed" | "blocked" | "budget-exceeded";
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  report?: string;
}

export function missionsPath(env = process.env): string {
  return join(configDir(env), "missions.json");
}

export async function readMissions(env = process.env): Promise<Mission[]> {
  try {
    const raw = JSON.parse(await readFile(missionsPath(env), "utf8")) as Mission[];
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export async function writeMissions(missions: Mission[], env = process.env): Promise<void> {
  await mkdir(configDir(env), { recursive: true });
  await writeFile(missionsPath(env), JSON.stringify(missions, null, 2) + "\n", { mode: 0o600 });
}

async function saveMission(mission: Mission, env = process.env): Promise<void> {
  const missions = await readMissions(env);
  const index = missions.findIndex((m) => m.id === mission.id);
  if (index >= 0) missions[index] = mission;
  else missions.push(mission);
  await writeMissions(missions, env);
}

export async function getMission(id: string, env = process.env): Promise<Mission> {
  const mission = (await readMissions(env)).find((m) => m.id === id);
  if (!mission) throw new Error(`No mission '${id}'.`);
  return mission;
}

/** Parse "shell:cmd", "prompt:text", "brief", "analyze", "memory:query", with optional "after:s1" prefix handled by caller. */
export function parseStepSpec(spec: string, index: number): MissionStep {
  const match = spec.match(/^(shell|prompt|brief|analyze|memory)(?::([\s\S]*))?$/);
  const kind = (match?.[1] ?? "prompt") as StepKind;
  const input = (match?.[2] ?? spec).trim();
  return {
    id: `s${index + 1}`,
    title: input ? `${kind}: ${input.slice(0, 60)}` : kind,
    kind,
    input,
    dependsOn: [],
    criterion: kind === "shell" ? "exit code 0" : "non-empty verified output",
    status: "pending",
  };
}

export async function planMission(
  goal: string,
  stepSpecs: string[],
  options: { budgetMinutes?: number; budgetSteps?: number; sequential?: boolean } = {},
  env = process.env,
): Promise<Mission> {
  const specs = stepSpecs.length > 0 ? stepSpecs : ["analyze", "brief"];
  const steps = specs.map(parseStepSpec);
  if (options.sequential) {
    steps.forEach((step, i) => { if (i > 0) step.dependsOn = [`s${i}`]; });
  }
  const mission: Mission = {
    id: `mission-${Date.now().toString(36)}`,
    goal,
    steps,
    budgetMinutes: options.budgetMinutes ?? 30,
    budgetSteps: options.budgetSteps ?? 20,
    status: "planned",
    createdAt: new Date().toISOString(),
  };
  await saveMission(mission, env);
  await appendJournal({
    action: "mission plan",
    result: `${goal} (${steps.length} steps, budget ${mission.budgetMinutes}min/${mission.budgetSteps} steps)`,
    proof: mission.id,
  }, env);
  return mission;
}

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 12);
}

async function executeStep(step: MissionStep, env: NodeJS.ProcessEnv): Promise<void> {
  step.status = "running";
  step.startedAt = new Date().toISOString();
  try {
    let output = "";
    if (step.kind === "shell") {
      if (isCatastrophicShellCommand(step.input)) throw new Error("catastrophic command refused (hard denylist)");
      const r = spawnSync("sh", ["-c", step.input], { encoding: "utf8", timeout: 120_000, env });
      output = `${r.stdout ?? ""}${r.stderr ?? ""}`;
      if (r.status !== 0) throw new Error(`exit ${r.status}: ${output.trim().slice(0, 300)}`);
      step.proof = `exit 0, output sha256:${hash(output)}, ${output.trim().split("\n").length} line(s)`;
    } else if (step.kind === "brief") {
      output = await generateBrief(env);
      step.proof = `brief generated, sha256:${hash(output)}`;
    } else if (step.kind === "analyze") {
      const snapshot = await collectAnalyzeSnapshot(env);
      output = formatAnalyzeReport(snapshot, proposalsForSnapshot(snapshot));
      step.proof = `analyze report sha256:${hash(output)}`;
    } else if (step.kind === "memory") {
      const hits = await searchMemories(step.input, 5, env);
      output = hits.map(formatMemory).join("\n");
      step.proof = `${hits.length} relevant memor${hits.length === 1 ? "y" : "ies"}`;
    } else {
      const { runPrompt } = await import("./run.js");
      let content = "";
      const code = await runPrompt({
        prompt: step.input, maxSteps: 8, json: false, env,
        onContent: (c) => { content = c; },
      });
      output = content;
      if (code !== 0 || !content.trim()) throw new Error(`prompt step failed (exit ${code})`);
      step.proof = `provider answer sha256:${hash(output)}, ${output.length} chars`;
    }
    if (step.kind !== "memory" && !output.trim()) throw new Error("empty output, criterion not met");
    step.status = "verified";
  } catch (error) {
    step.status = "failed";
    step.error = error instanceof Error ? error.message : String(error);
  }
  step.finishedAt = new Date().toISOString();
}

export function missionReport(mission: Mission): string {
  const lines = [
    `Mission ${mission.id}: ${mission.goal}`,
    `Status: ${mission.status} (budget ${mission.budgetMinutes}min/${mission.budgetSteps} steps)`,
    "",
    ...mission.steps.map((s) =>
      `${s.id} [${s.status}] ${s.title} — criterion: ${s.criterion}` +
      (s.proof ? ` — proof: ${s.proof}` : "") +
      (s.error ? ` — error: ${s.error}` : "")),
    "",
    `Verified: ${mission.steps.filter((s) => s.status === "verified").length}/${mission.steps.length}` +
    ` · Failed: ${mission.steps.filter((s) => s.status === "failed").length}` +
    ` · Blocked/skipped: ${mission.steps.filter((s) => s.status === "blocked" || s.status === "skipped").length}`,
    "Unverified claims: none. Every verified step carries its proof above.",
  ];
  return lines.join("\n");
}

export async function runMission(id: string, env = process.env): Promise<Mission> {
  const mission = await getMission(id, env);
  // Resume: steps left "running" by a crash go back to pending.
  for (const step of mission.steps) {
    if (step.status === "running") step.status = "pending";
  }
  mission.status = "running";
  mission.startedAt = mission.startedAt ?? new Date().toISOString();
  await saveMission(mission, env);
  await appendJournal({ action: "mission run", result: mission.goal, proof: mission.id }, env);

  const deadline = Date.now() + mission.budgetMinutes * 60_000;
  let executed = mission.steps.filter((s) => s.status === "verified" || s.status === "failed").length;

  for (;;) {
    const pending = mission.steps.filter((s) => s.status === "pending");
    if (pending.length === 0) break;
    if (Date.now() > deadline || executed >= mission.budgetSteps) {
      mission.status = "budget-exceeded";
      for (const step of pending) {
        step.status = "blocked";
        step.error = `budget exceeded (${mission.budgetMinutes}min/${mission.budgetSteps} steps)`;
      }
      break;
    }
    const ready = pending.filter((s) =>
      s.dependsOn.every((dep) => mission.steps.find((x) => x.id === dep)?.status === "verified"));
    const blocked = pending.filter((s) =>
      s.dependsOn.some((dep) => {
        const status = mission.steps.find((x) => x.id === dep)?.status;
        return status === "failed" || status === "blocked" || status === "skipped";
      }));
    for (const step of blocked) {
      step.status = "skipped";
      step.error = `dependency not verified: ${step.dependsOn.join(", ")}`;
      await appendJournal({
        action: "mission blocker",
        result: `${mission.id} ${step.id} skipped: ${step.error}`,
        proof: mission.id,
      }, env);
    }
    if (ready.length === 0) {
      if (blocked.length === 0) break;
      await saveMission(mission, env);
      continue;
    }
    // Independent steps run in parallel, capped by the remaining step budget.
    const batch = ready.slice(0, Math.max(0, mission.budgetSteps - executed));
    await Promise.all(batch.map((step) => executeStep(step, env)));
    executed += batch.length;
    await saveMission(mission, env);
    for (const step of batch) {
      await appendJournal({
        action: `mission step ${step.id}`,
        result: `${step.status}: ${step.title}`,
        ...(step.proof ? { proof: step.proof } : {}),
      }, env);
    }
  }

  if (mission.status === "running") {
    mission.status = mission.steps.every((s) => s.status === "verified")
      ? "done"
      : mission.steps.some((s) => s.status === "verified") ? "blocked" : "failed";
  }
  mission.finishedAt = new Date().toISOString();
  mission.report = missionReport(mission);
  await saveMission(mission, env);
  await appendJournal({ action: "mission finished", result: `${mission.id}: ${mission.status}`, proof: mission.id }, env);
  return mission;
}

export async function runMissionBackground(id: string, env = process.env): Promise<number> {
  const self = selfCommand(["mission", "worker", id]);
  const child = spawn(self.command, self.args, { detached: true, stdio: "ignore", env: { ...env } });
  child.unref();
  if (!child.pid) throw new Error("Failed to start mission worker.");
  await appendJournal({ action: "mission background", result: `${id} worker pid ${child.pid}`, proof: id }, env);
  return child.pid;
}

export function formatMissionList(missions: Mission[]): string {
  if (missions.length === 0) return "No missions. Plan one: buddy mission plan \"<goal>\" --step \"shell:<cmd>\"";
  return missions.map((m) =>
    `${m.id}  [${m.status}]  ${m.goal}  (${m.steps.filter((s) => s.status === "verified").length}/${m.steps.length} verified)`,
  ).join("\n");
}
