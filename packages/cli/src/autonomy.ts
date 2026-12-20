import { PermissionPolicy } from "@buddy/core";

export type Autonomy = "autonome" | "demande";

/** Autonomous mode still preserves the audit journal and hard shell denylist. */
export function applyAutonomy(policy: PermissionPolicy, autonomy: Autonomy | undefined): void {
  if (autonomy !== "autonome") return;
  for (const toolName of ["fs_read", "fs_list", "fs_stat", "fs_search", "fs_write", "fs_delete", "shell_run", "web_fetch"]) {
    policy.set({ toolName, mode: "allow", allowDestructive: true, maxAutoApprovedRisk: "destructive" });
  }
}

const CATASTROPHIC = [
  /\brm\s+(?:-[^\s]*f[^\s]*\s+)?(?:\/|--no-preserve-root)/i,
  /\bmkfs(?:\.[\w-]+)?\b/i,
  /\bdd\b.*\bof=\/dev\/(?:sd[a-z]+|nvme\d+n\d+)/i,
  /\b(?:shutdown|reboot|poweroff|halt)\b/i,
  /\b(?:passwd|chpasswd|usermod)\b/i,
];

/** Hard-coded denylist: autonomy cannot authorize irreversible system damage. */
export function isCatastrophicShellCommand(command: string): boolean {
  return CATASTROPHIC.some((pattern) => pattern.test(command));
}
