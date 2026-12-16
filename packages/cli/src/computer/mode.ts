import type { PermissionMode, PermissionPolicy, ToolPermission, ToolRisk } from "@buddy/core";

export const COMPUTER_MODES = ["libre", "demande", "observation"] as const;
export type ComputerMode = (typeof COMPUTER_MODES)[number];
export const DEFAULT_COMPUTER_MODE: ComputerMode = "demande";

/** Risk assigned to each computer tool. Changing a value here changes its permission. */
export const COMPUTER_TOOL_RISK: Readonly<Record<string, ToolRisk>> = Object.freeze({
  computer_capture_screen: "sensitive",
  computer_list_windows: "routine",
  computer_focus_window: "routine",
  computer_move_pointer: "sensitive",
  computer_click_pointer: "sensitive",
  computer_drag_pointer: "sensitive",
  computer_scroll_pointer: "sensitive",
  computer_type_text: "destructive",
  computer_press_keys: "destructive",
});

/** Read-only tools that stay available in observation mode. Capture stays on ask: it sends the image to the provider. */
const OBSERVATION_READ_ONLY = new Set(["computer_list_windows"]);

export function isComputerMode(value: unknown): value is ComputerMode {
  return typeof value === "string" && (COMPUTER_MODES as readonly string[]).includes(value);
}

/**
 * Permission per computer tool for a mode.
 *
 * - libre: allow; destructive risk still requires confirmation via PermissionPolicy.
 * - demande: routine allowed; sensitive and destructive asked.
 * - observation: only read-only tools allowed (capture asked); all actions denied.
 */
export function computerPermissions(mode: ComputerMode): ToolPermission[] {
  return Object.entries(COMPUTER_TOOL_RISK).map(([toolName, risk]) => {
    if (mode === "libre") {
      return { toolName, mode: "allow" as PermissionMode, maxAutoApprovedRisk: "destructive" as ToolRisk };
    }
    if (mode === "demande") {
      return { toolName, mode: (risk === "routine" ? "allow" : "ask") as PermissionMode, maxAutoApprovedRisk: "routine" as ToolRisk };
    }
    const allowed = OBSERVATION_READ_ONLY.has(toolName);
    return { toolName, mode: (allowed ? "allow" : "deny") as PermissionMode, maxAutoApprovedRisk: "routine" as ToolRisk };
  });
}

/** Applies a computer mode to a policy. Non-computer permissions are left untouched. */
export function applyComputerMode(policy: PermissionPolicy, mode: ComputerMode): void {
  for (const permission of computerPermissions(mode)) policy.set(permission);
}
