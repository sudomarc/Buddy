import { PermissionPolicy } from "@buddy/core";

export type Autonomy = "autonome" | "demande";

/** Autonomous mode still preserves the audit journal and hard shell denylist. */
export function applyAutonomy(policy: PermissionPolicy, autonomy: Autonomy | undefined): void {
  if (autonomy !== "autonome") return;
  for (const toolName of ["fs_read", "fs_list", "fs_stat", "fs_search", "fs_write", "fs_delete", "shell_run", "web_fetch"]) {
    policy.set({ toolName, mode: "allow", allowDestructive: true, maxAutoApprovedRisk: "destructive" });
  }
}

const BLOCK_DEVICE = String.raw`/dev/(?:sd[a-z]+|nvme\d+n\d+|mmcblk\d+|vd[a-z]+|hd[a-z]+|xvd[a-z]+)`;
/** Absolute targets whose recursive destruction is catastrophic. /tmp cleanup stays allowed. */
function isCatastrophicTarget(token: string): boolean {
  const target = token.replace(/^['"]|['"]$/g, "");
  if (target === "~" || target.startsWith("~/") || target === "$HOME" || target.startsWith("$HOME/")) return true;
  if (!target.startsWith("/")) return false;
  if (target === "/tmp" || target.startsWith("/tmp/") || target === "/var/tmp" || target.startsWith("/var/tmp/")) return false;
  return true;
}

function hasRecursiveAndForce(tokens: string[]): boolean {
  let recursive = false;
  let force = false;
  for (const token of tokens) {
    if (token === "--recursive") recursive = true;
    else if (token === "--force") force = true;
    else if (/^-[a-zA-Z]+$/.test(token)) {
      if (/[rR]/.test(token)) recursive = true;
      if (token.includes("f")) force = true;
    }
  }
  return recursive && force;
}

function segmentIsCatastrophic(segment: string): boolean {
  const tokens = segment.trim().split(/\s+/).filter(Boolean);
  // Strip leading sudo / env assignments so `sudo rm -rf /` is still seen.
  while (tokens.length > 0 && (tokens[0] === "sudo" || /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[0] ?? ""))) {
    tokens.shift();
  }
  const command = (tokens[0] ?? "").split("/").pop() ?? "";
  const args = tokens.slice(1);
  if (!command) return false;

  if (command === "rm") {
    const destructive = hasRecursiveAndForce(args) || args.includes("--no-preserve-root");
    return destructive && args.some((arg) => !arg.startsWith("-") && isCatastrophicTarget(arg));
  }
  if (command === "find") {
    const root = args.find((arg) => !arg.startsWith("-"));
    return root !== undefined && isCatastrophicTarget(root)
      && (args.includes("-delete") || (args.includes("-exec") && args.some((arg) => /(^|\/)rm$/.test(arg))));
  }
  if (/^mkfs(\.[\w-]+)?$/.test(command)) return true;
  if (["wipefs", "blkdiscard", "shred"].includes(command)) {
    return args.some((arg) => new RegExp("^" + BLOCK_DEVICE).test(arg));
  }
  if (command === "dd") {
    return args.some((arg) => new RegExp("^of=" + BLOCK_DEVICE).test(arg));
  }
  if (["shutdown", "reboot", "poweroff", "halt"].includes(command)) return true;
  if ((command === "init" || command === "telinit") && args.some((arg) => arg === "0" || arg === "6")) return true;
  if (command === "systemctl" && args.some((arg) => ["poweroff", "reboot", "halt"].includes(arg))) return true;
  if (["passwd", "chpasswd", "usermod", "userdel", "groupdel"].includes(command)) return true;
  if (command === "chmod" || command === "chown") {
    const recursive = args.some((arg) => arg === "--recursive" || /^-[a-zA-Z]*R/.test(arg));
    return recursive && args.some((arg) => !arg.startsWith("-") && isCatastrophicTarget(arg)
      && (arg === "/" || arg === "/*" || /^\/(etc|usr|var|boot|bin|sbin|lib|home|root)(\/|$)/.test(arg)));
  }
  // Redirection onto a raw block device, e.g. `cat img > /dev/sda`.
  return new RegExp(String.raw`>\s*` + BLOCK_DEVICE).test(segment);
}

/**
 * Hard-coded denylist: autonomy cannot authorize irreversible system damage.
 * This is a last barrier against plainly-written catastrophic commands, not a
 * sandbox: obfuscated shell (quoting tricks, interpreters) can evade any
 * denylist, which is why the journal and the emergency stop also exist.
 * Only command position is inspected, so `echo shutdown` stays allowed.
 */
export function isCatastrophicShellCommand(command: string): boolean {
  if (/:\s*\(\s*\)\s*\{[^}]*:\s*\|\s*:/.test(command)) return true; // fork bomb
  return command.split(/[;\n]|&&|\|\||(?<!\|)\|(?!\|)|&/).some(segmentIsCatastrophic);
}
