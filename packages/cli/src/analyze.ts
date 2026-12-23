import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { homedir } from "node:os";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

const execFileAsync = promisify(execFile);
export interface AnalyzeSnapshot {
  diskFreeBytes?: number;
  diskTotalBytes?: number;
  memoryFreeBytes?: number;
  load1?: number;
  uptimeSeconds?: number;
  failedUserServices: string[];
  dirtyRepositories: string[];
  largestHomeEntries: Array<{ path: string; bytes: number }>;
  topProcesses: Array<{ pid: string; command: string; cpu: number; memory: number }>;
}
export interface AnalyzeProposal { finding: string; risk: string; action: string; }

export async function collectAnalyzeSnapshot(env: NodeJS.ProcessEnv = process.env): Promise<AnalyzeSnapshot> {
  const snapshot: AnalyzeSnapshot = { failedUserServices: [], dirtyRepositories: [], largestHomeEntries: [], topProcesses: [] };
  try {
    const { stdout } = await execFileAsync("df", ["-Pk", homedir()]);
    const line = stdout.trim().split("\n").pop()?.trim().split(/\s+/);
    if (line && line.length >= 5) { snapshot.diskTotalBytes = Number(line[1]) * 1024; snapshot.diskFreeBytes = Number(line[3]) * 1024; }
  } catch {}
  try {
    const { stdout } = await execFileAsync("free", ["-b"]);
    const line = stdout.split("\n").find((value) => value.startsWith("Mem:"))?.trim().split(/\s+/);
    if (line && line.length >= 4) snapshot.memoryFreeBytes = Number(line[6] ?? line[3]);
  } catch {}
  try { snapshot.load1 = Number((await import("node:os")).loadavg()[0]); } catch {}
  try { snapshot.uptimeSeconds = (await import("node:os")).uptime(); } catch {}
  try {
    const { stdout } = await execFileAsync("ps", ["-eo", "pid=,pcpu=,pmem=,comm=", "--sort=-pcpu"]);
    snapshot.topProcesses = stdout.trim().split("\n").slice(0, 5).map((line) => {
      const parts = line.trim().split(/\s+/);
      return { pid: parts[0] ?? "", cpu: Number(parts[1] ?? 0), memory: Number(parts[2] ?? 0), command: parts.slice(3).join(" ") };
    });
  } catch {}
  try {
    const { stdout } = await execFileAsync("systemctl", ["--user", "--failed", "--no-legend", "--plain"]);
    snapshot.failedUserServices = stdout.trim() ? stdout.trim().split("\n").map((line) => line.trim().split(/\s+/)[0] ?? "").filter(Boolean) : [];
  } catch {}
  await scanGit(homedir(), snapshot, 2, env);
  try {
    const entries = await readdir(homedir(), { withFileTypes: true });
    const sizes = await Promise.all(entries.filter((entry) => !entry.name.startsWith(".")).slice(0, 100).map(async (entry) => {
      const path = join(homedir(), entry.name);
      try {
        const { stdout } = await execFileAsync("du", ["-sb", path], { timeout: 3_000 });
        return { path, bytes: Number(stdout.trim().split(/\s+/)[0] ?? 0) };
      } catch { return { path, bytes: 0 }; }
    }));
    snapshot.largestHomeEntries = sizes.sort((a, b) => b.bytes - a.bytes).slice(0, 10);
  } catch {}
  return snapshot;
}

async function scanGit(root: string, snapshot: AnalyzeSnapshot, depth: number, env: NodeJS.ProcessEnv): Promise<void> {
  if (depth < 0 || snapshot.dirtyRepositories.length >= 50) return;
  let entries: Array<{ name: string; isDirectory(): boolean }> = [];
  try { entries = await readdir(root, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (entry.name.startsWith(".") && entry.name !== ".git") continue;
    const path = join(root, entry.name);
    if (entry.name === ".git") {
      try {
        const { stdout } = await execFileAsync("git", ["-C", root, "status", "--porcelain"], { env });
        if (stdout.trim()) snapshot.dirtyRepositories.push(root);
      } catch {}
      continue;
    }
    if (entry.isDirectory()) await scanGit(path, snapshot, depth - 1, env);
  }
}

export function proposalsForSnapshot(snapshot: AnalyzeSnapshot): AnalyzeProposal[] {
  const proposals: AnalyzeProposal[] = [];
  if (snapshot.diskFreeBytes !== undefined && snapshot.diskTotalBytes !== undefined && snapshot.diskFreeBytes / snapshot.diskTotalBytes < 0.1) {
    proposals.push({ finding: "L'espace disque disponible est inférieur à 10 %.", risk: "Risque de panne ou de perte de données lors d'écritures.", action: "Identifier puis supprimer ou archiver les fichiers volumineux inutiles après validation." });
  }
  for (const service of snapshot.failedUserServices) proposals.push({ finding: `Le service utilisateur ${service} est en échec.`, risk: "Une fonction utilisateur peut être indisponible.", action: `Inspecter les journaux avec systemctl --user status ${service}; ne pas redémarrer automatiquement.` });
  if (snapshot.dirtyRepositories.length) proposals.push({ finding: `${snapshot.dirtyRepositories.length} dépôt(s) Git ont des changements non commités.`, risk: "Une action de nettoyage pourrait supprimer du travail.", action: "Examiner chaque diff et sauvegarder ou committer explicitement avant toute maintenance." });
  return proposals;
}

function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return "unknown";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

/** Read-only report: findings and proposals only, nothing is executed. */
export function formatAnalyzeReport(snapshot: AnalyzeSnapshot, proposals: AnalyzeProposal[]): string {
  const lines = [
    "BUDDY analyze (read-only: nothing was changed)",
    `Disk free: ${formatBytes(snapshot.diskFreeBytes)} of ${formatBytes(snapshot.diskTotalBytes)}`,
    `Memory available: ${formatBytes(snapshot.memoryFreeBytes)}`,
    `Load (1 min): ${snapshot.load1 === undefined ? "unknown" : snapshot.load1.toFixed(2)}`,
    `Uptime: ${snapshot.uptimeSeconds === undefined ? "unknown" : `${Math.floor(snapshot.uptimeSeconds / 3600)}h ${Math.floor((snapshot.uptimeSeconds % 3600) / 60)}m`}`,
    `Failed user services: ${snapshot.failedUserServices.length ? snapshot.failedUserServices.join(", ") : "none"}`,
    `Git repositories with uncommitted changes: ${snapshot.dirtyRepositories.length}`,
    ...snapshot.dirtyRepositories.slice(0, 10).map((path) => `  - ${path}`),
  ];
  if (snapshot.topProcesses.length) {
    lines.push("Top processes by CPU:");
    for (const proc of snapshot.topProcesses) lines.push(`  - ${proc.command} (pid ${proc.pid}, cpu ${proc.cpu}%, mem ${proc.memory}%)`);
  }
  if (snapshot.largestHomeEntries.length) {
    lines.push("Largest entries in your home directory:");
    for (const entry of snapshot.largestHomeEntries.slice(0, 5)) lines.push(`  - ${entry.path}: ${formatBytes(entry.bytes)}`);
  }
  if (proposals.length) {
    lines.push("Proposals (not executed):");
    for (const proposal of proposals) {
      lines.push(`  - ${proposal.finding}`);
      lines.push(`    Risk: ${proposal.risk}`);
      lines.push(`    Suggested action: ${proposal.action}`);
    }
  } else {
    lines.push("Proposals: none. Nothing needs attention.");
  }
  return lines.join("\n");
}
