import { spawnSync } from "node:child_process";
import { lstat, readdir, rm, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { configDir } from "./config/paths.js";
import { openCredentialVault } from "./config/vault.js";
import { localAiDataDirectory, stopLocalAiServer } from "./local-ai.js";
import { systemdUnitPath, uninstallDaemon } from "./presence.js";
import { stopSpeaking } from "./voice.js";

/**
 * Factory reset (`buddy reset`).
 *
 * Removes every piece of Buddy state — configuration, memory, journal,
 * missions, connectors and consents, voice, paired devices, autonomy,
 * daemon unit, CLI recovery data and OS-vault credentials when the vault is
 * accessible — and nothing else. The installed package is never touched and
 * no path outside the known Buddy directories is ever deleted. The
 * downloaded local-AI model is removed too unless --keep-local-ai is given,
 * because re-downloading it on a slow connection is expensive.
 */

export interface ResetTarget {
  label: string;
  path: string;
  exists: boolean;
  /** Entry names directly inside, for directories that exist. */
  entries?: string[];
}

export interface ResetPlan {
  targets: ResetTarget[];
  keepLocalAi: boolean;
  localAiPath: string;
  /** Paths kept on purpose (local AI with --keep-local-ai). */
  kept: string[];
}

export interface ResetOptions {
  yes: boolean;
  dryRun: boolean;
  keepLocalAi: boolean;
  env: NodeJS.ProcessEnv;
  input?: NodeJS.ReadStream;
  output?: NodeJS.WriteStream;
  /** Test seam: replaces the OS credential vault. */
  vaultFactory?: typeof openCredentialVault;
}

function cliDataDir(env: NodeJS.ProcessEnv): string {
  const override = env.BUDDY_DATA_DIR?.trim();
  if (override) return override;
  return join(env.HOME?.trim() || homedir(), ".buddy", "cli");
}

/**
 * Refuses paths that can never be a Buddy state directory: filesystem root,
 * the home directory itself or any ancestor of it, and system directories.
 * A mis-set BUDDY_CONFIG_DIR/BUDDY_DATA_DIR must not turn reset into rm -rf /.
 */
export function assertSafeResetPath(path: string, env: NodeJS.ProcessEnv = process.env): string {
  const resolved = resolve(path);
  const home = resolve(env.HOME?.trim() || homedir());
  const forbidden = new Set(["/", home, "/etc", "/usr", "/var", "/bin", "/sbin", "/boot", "/sys", "/proc", "/dev"]);
  if (forbidden.has(resolved) || home.startsWith(resolved + sep)) {
    throw new Error(`Refusing factory reset: '${resolved}' is not a Buddy state directory.`);
  }
  return resolved;
}

async function describeTarget(label: string, path: string): Promise<ResetTarget> {
  try {
    const info = await lstat(path);
    if (info.isDirectory()) {
      const entries = await readdir(path).catch(() => [] as string[]);
      return { label, path, exists: true, entries: entries.sort() };
    }
    return { label, path, exists: true };
  } catch {
    return { label, path, exists: false };
  }
}

export async function planReset(
  env: NodeJS.ProcessEnv = process.env,
  keepLocalAi = false,
): Promise<ResetPlan> {
  const localAiPath = assertSafeResetPath(localAiDataDirectory(env), env);
  const raw: Array<{ label: string; path: string }> = [
    { label: "Configuration, mémoire, journal, missions, connecteurs, voix, appareils, autonomie", path: configDir(env) },
    { label: "Service daemon (systemd utilisateur)", path: systemdUnitPath(env) },
    { label: "Données CLI (récupération des opérations)", path: cliDataDir(env) },
  ];
  if (!keepLocalAi) {
    raw.push({ label: "IA locale téléchargée (modèle et runtime)", path: localAiPath });
  }

  const targets: ResetTarget[] = [];
  const seen: string[] = [];
  for (const entry of raw) {
    const path = assertSafeResetPath(entry.path, env);
    // Skip duplicates and anything already covered by a parent target,
    // unless keeping the local AI requires descending into the parent.
    if (seen.some((parent) => path === parent || path.startsWith(parent + sep))) continue;
    seen.push(path);
    targets.push(await describeTarget(entry.label, path));
  }

  return {
    targets,
    keepLocalAi,
    localAiPath,
    kept: keepLocalAi ? [localAiPath] : [],
  };
}

export function formatResetPlan(plan: ResetPlan): string {
  const lines = [
    "Réinitialisation d'usine de Buddy — voici exactement ce qui sera supprimé :",
    "",
  ];
  for (const target of plan.targets) {
    lines.push(`  ${target.exists ? "SUPPRIMER" : "absent   "}  ${target.path}`);
    lines.push(`             ${target.label}`);
    if (target.entries && target.entries.length > 0) {
      lines.push(`             contenu : ${target.entries.join(", ")}`);
    }
  }
  lines.push("  SUPPRIMER  credentials Buddy du coffre du système (si le coffre est accessible)");
  lines.push("  ARRÊTER    daemon Buddy, voix en cours, serveur IA locale");
  if (plan.keepLocalAi) {
    lines.push("");
    lines.push(`Conservé (--keep-local-ai) : ${plan.localAiPath}`);
  } else {
    lines.push("");
    lines.push("L'IA locale téléchargée part aussi. Pour la garder : buddy reset --keep-local-ai");
  }
  lines.push("Le paquet Buddy installé n'est pas touché. Aucun fichier hors de ces chemins n'est supprimé.");
  return lines.join("\n");
}

/** Deletes one target without ever following a symlink into its destination. */
async function deleteTarget(path: string, keepPath?: string): Promise<void> {
  const info = await lstat(path).catch(() => undefined);
  if (!info) return;
  if (info.isSymbolicLink() || !info.isDirectory()) {
    await unlink(path);
    return;
  }
  if (keepPath && (keepPath === path || keepPath.startsWith(path + sep))) {
    // Delete everything except the kept subtree (local AI inside CLI data).
    for (const entry of await readdir(path)) {
      const child = join(path, entry);
      if (keepPath === child || keepPath.startsWith(child + sep)) {
        if (keepPath !== child) await deleteTarget(child, keepPath);
        continue;
      }
      await deleteTarget(child);
    }
    return;
  }
  await rm(path, { recursive: true, force: true });
}

export async function runReset(options: ResetOptions): Promise<number> {
  const { env } = options;
  const output = options.output ?? process.stdout;
  const write = (text: string): void => { output.write(text.endsWith("\n") ? text : `${text}\n`); };

  const plan = await planReset(env, options.keepLocalAi);
  write(formatResetPlan(plan));

  if (options.dryRun) {
    write("");
    write("Dry-run : rien n'a été supprimé, arrêté ou modifié.");
    return 0;
  }

  if (!options.yes) {
    const input = options.input ?? process.stdin;
    if (!input.isTTY) {
      write("");
      write("Reset annulé : confirmation impossible hors terminal. Utilise 'buddy reset --yes' pour les scripts.");
      return 1;
    }
    const rl = createInterface({ input, output });
    const answer = await new Promise<string>((resolveAnswer) => {
      rl.question("\nTape RESET pour confirmer la réinitialisation d'usine : ", resolveAnswer);
    });
    rl.close();
    if (answer.trim() !== "RESET") {
      write("Reset annulé : rien n'a été supprimé.");
      return 1;
    }
  }

  const failures: string[] = [];

  // Stop everything that could rewrite state while we delete it.
  await uninstallDaemon(env).catch((error: unknown) => {
    failures.push(`daemon : ${error instanceof Error ? error.message : String(error)}`);
  });
  await stopSpeaking(env).catch(() => false);
  await stopLocalAiServer(env).catch((error: unknown) => {
    failures.push(`serveur IA locale : ${error instanceof Error ? error.message : String(error)}`);
  });
  // A unit file can outlive its config; disable it best-effort before removal.
  spawnSync("systemctl", ["--user", "disable", "buddy.service"], { encoding: "utf8", timeout: 10000 });

  // OS-vault credentials, when the vault is accessible.
  let vaultNote = "coffre du système inaccessible : aucun credential OS supprimé (déverrouille le coffre puis 'buddy auth list' / 'buddy auth logout <provider>')";
  try {
    const vault = await (options.vaultFactory ?? openCredentialVault)(env);
    try {
      const credentials = await vault.listCredentials();
      const removed: string[] = [];
      for (const credential of credentials) {
        if (await vault.deleteCredential(credential.id)) removed.push(credential.id);
        else failures.push(`credential '${credential.id}' non supprimé du coffre`);
      }
      const remaining = await vault.listCredentials();
      vaultNote = remaining.length === 0
        ? `credentials du coffre supprimés : ${removed.length > 0 ? removed.join(", ") : "aucun"}`
        : `credentials restants dans le coffre : ${remaining.map((entry) => entry.id).join(", ")}`;
      if (remaining.length > 0) failures.push(vaultNote);
    } finally {
      await vault.close();
    }
  } catch {
    // vaultNote already carries the honest "inaccessible" message.
  }

  for (const target of plan.targets) {
    try {
      await deleteTarget(target.path, options.keepLocalAi ? plan.localAiPath : undefined);
    } catch (error) {
      failures.push(`${target.path} : ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Verify what is actually left; report partial failure honestly.
  const remaining: string[] = [];
  for (const target of plan.targets) {
    const info = await lstat(target.path).catch(() => undefined);
    if (!info) continue;
    if (options.keepLocalAi && info.isDirectory()
      && (plan.localAiPath === target.path || plan.localAiPath.startsWith(target.path + sep))) {
      const entries = await readdir(target.path).catch(() => [] as string[]);
      const keptName = plan.localAiPath.slice(target.path.length + 1).split(sep)[0];
      const extra = entries.filter((entry) => entry !== keptName);
      if (extra.length > 0) remaining.push(`${target.path} (reste : ${extra.join(", ")})`);
      continue;
    }
    remaining.push(target.path);
  }
  if (remaining.length > 0) failures.push(`chemins restants : ${remaining.join(", ")}`);

  write("");
  write(vaultNote);
  if (options.keepLocalAi) write(`IA locale conservée : ${plan.localAiPath}`);
  if (failures.length > 0) {
    write("Reset PARTIEL — ce qui n'a pas pu être fait :");
    for (const failure of failures) write(`  - ${failure}`);
    return 1;
  }
  write("Buddy est revenu aux paramètres d'usine : aucun provider, aucune mémoire, aucun consentement hérité.");
  write("Premier lancement : buddy   (ou 'buddy auth login nvidia' pour brancher NVIDIA)");
  return 0;
}
