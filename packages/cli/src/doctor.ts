import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { readApiKey, DEFAULT_API_KEY_ENV } from "./runtime.js";
import { resolveProviderDefinition } from "./config/active.js";
import { resolveCredential } from "./config/credentials.js";
import { authFileMode, readConfig } from "./config/store.js";
import { emptyAuthStore, openCredentialVault } from "./config/vault.js";
import { writeOut } from "./output.js";

export type CheckStatus = "ok" | "warn" | "fail";
export interface Check { name: string; status: CheckStatus; detail: string; }
export interface DoctorReport { checks: Check[]; ok: boolean; }

const requiredNodeMajor = 22;
const x11Tools = ["xdotool", "wmctrl", "scrot", "yad"] as const;

async function findExecutable(command: string, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  const path = env.PATH;
  if (!path) return undefined;
  for (const directory of path.split(delimiter)) {
    if (!directory) continue;
    const candidate = join(directory, command);
    try { await access(candidate, constants.X_OK); return candidate; }
    catch { /* Try the next PATH entry. */ }
  }
  return undefined;
}

export async function collectDoctorReport(env: NodeJS.ProcessEnv = process.env): Promise<DoctorReport> {
  const checks: Check[] = [];
  const nodeMajor = Number.parseInt(process.versions.node.split(".")[0] ?? "0", 10);
  checks.push({ name: "node", status: nodeMajor >= requiredNodeMajor ? "ok" : "fail", detail: `v${process.versions.node} (requires >= ${requiredNodeMajor})` });
  checks.push({ name: "platform", status: process.platform === "linux" ? "ok" : "warn", detail: `${process.platform} ${process.arch}` });
  const apiKeySet = readApiKey(DEFAULT_API_KEY_ENV, env) !== undefined;
  checks.push({
    name: "credentials",
    status: apiKeySet ? "ok" : "warn",
    detail: apiKeySet ? `${DEFAULT_API_KEY_ENV} is set (value not shown)` : `${DEFAULT_API_KEY_ENV} is not set (only needed for authenticated providers)`,
  });

  const configured = await describeStoredCredentials(env);
  checks.push(configured.vaultCheck, configured.check, configured.fileCheck);

  if (process.platform === "linux") {
    const display = env.DISPLAY;
    checks.push({ name: "display", status: display ? "ok" : "warn", detail: display ? `DISPLAY=${display}` : "DISPLAY is not set; desktop control is unavailable" });
    checks.push({ name: "session", status: "ok", detail: env.XDG_SESSION_TYPE ? `XDG_SESSION_TYPE=${env.XDG_SESSION_TYPE}` : "XDG_SESSION_TYPE is not set" });
    for (const tool of x11Tools) {
      const found = await findExecutable(tool, env);
      checks.push({ name: `tool:${tool}`, status: found ? "ok" : "warn", detail: found ?? "not found on PATH (optional unless using desktop control)" });
    }
  }
  return { checks, ok: checks.every((check) => check.status !== "fail") };
}

/** Inspect native credential status without reading any plaintext key values. */
async function describeStoredCredentials(env: NodeJS.ProcessEnv): Promise<{ vaultCheck: Check; check: Check; fileCheck: Check }> {
  let config;
  try { config = await readConfig(env); }
  catch (error) {
    return {
      vaultCheck: { name: "credential-vault", status: "warn", detail: "OS keyring status could not be checked" },
      check: { name: "provider", status: "fail", detail: error instanceof Error ? error.message : "Configuration could not be read" },
      fileCheck: { name: "credential-file", status: "ok", detail: "not inspected because configuration is invalid" },
    };
  }

  let vaultIds = new Set<string>();
  let vaultCheck: Check;
  try {
    const vault = await openCredentialVault(env);
    try { vaultIds = new Set((await vault.listCredentials()).map((entry) => entry.id)); }
    finally { await vault.close(); }
    vaultCheck = { name: "credential-vault", status: "ok", detail: "verified native OS keyring is available" };
  } catch {
    vaultCheck = {
      name: "credential-vault",
      status: "warn",
      detail: "no verified native OS keyring is available; BUDDY will not save or load auth.json keys",
    };
  }

  const provider = config.provider ? resolveProviderDefinition(config, config.provider) : undefined;
  let check: Check;
  if (!provider) {
    check = { name: "provider", status: "warn", detail: "no provider configured (run buddy auth login)" };
  } else {
    const environmentCredential = resolveCredential(provider, emptyAuthStore(), env);
    const inVault = vaultIds.has(provider.id);
    const origin = inVault
      ? "OS keyring"
      : environmentCredential.source === "environment"
        ? `environment variable ${environmentCredential.envName ?? ""}`
        : "no credential";
    const available = inVault || environmentCredential.source === "environment";
    check = {
      name: "provider",
      status: !available && provider.requiresKey ? "warn" : "ok",
      detail: `${provider.id} · ${origin}${environmentCredential.fingerprint && !inVault ? ` · sha256:${environmentCredential.fingerprint}` : ""}`,
    };
  }

  const mode = await authFileMode(env);
  const fileCheck: Check = mode === undefined
    ? { name: "credential-file", status: "ok", detail: "no legacy auth.json file" }
    : {
        name: "credential-file",
        status: "warn",
        detail: `legacy plaintext auth.json exists (mode ${mode.toString(8).padStart(4, "0")}); BUDDY will not read it. Unlock the OS keyring and run buddy auth list to migrate it safely.`,
      };
  return { vaultCheck, check, fileCheck };
}

export function formatDoctorReport(report: DoctorReport): string {
  const lines = report.checks.map((check) => {
    const label = check.status.toUpperCase().padEnd(4);
    return `  ${label}  ${check.name.padEnd(18)} ${check.detail}`;
  });
  const failures = report.checks.filter((check) => check.status === "fail").length;
  const warnings = report.checks.filter((check) => check.status === "warn").length;
  lines.push("");
  lines.push(report.ok ? `Doctor completed with ${warnings} warning(s).` : `Doctor found ${failures} failure(s) and ${warnings} warning(s).`);
  return lines.join("\n");
}

export async function runDoctor(json: boolean, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const report = await collectDoctorReport(env);
  if (json) writeOut(JSON.stringify(report, null, 2));
  else writeOut(formatDoctorReport(report));
  return report.ok ? 0 : 1;
}
