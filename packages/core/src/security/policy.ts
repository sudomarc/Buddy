export type ToolRisk = "routine" | "sensitive" | "destructive" | "financial";
export type PermissionMode = "allow" | "ask" | "deny";

export interface ToolPermission {
  toolName: string;
  mode: PermissionMode;
  /** Risk levels above this threshold are never auto-approved. */
  maxAutoApprovedRisk?: ToolRisk;
}

export interface PermissionDecision {
  allowed: boolean;
  requiresConfirmation: boolean;
  reason: string;
}

const riskOrder: Record<ToolRisk, number> = {
  routine: 0,
  sensitive: 1,
  destructive: 2,
  financial: 3,
};

export class PermissionPolicy {
  private readonly permissions = new Map<string, ToolPermission>();

  constructor(permissions: ToolPermission[] = []) {
    for (const permission of permissions) this.set(permission);
  }

  set(permission: ToolPermission): void {
    this.permissions.set(permission.toolName, { ...permission });
  }

  revoke(toolName: string): void {
    this.permissions.delete(toolName);
  }

  evaluate(toolName: string, risk: ToolRisk): PermissionDecision {
    const permission = this.permissions.get(toolName);
    if (!permission || permission.mode === "deny") {
      return { allowed: false, requiresConfirmation: false, reason: "No permission granted for this tool." };
    }
    if (permission.mode === "ask") {
      return { allowed: false, requiresConfirmation: true, reason: "This tool requires user confirmation." };
    }
    // Financial operations remain confirmation-gated. Other risks are governed by
    // the explicit per-tool maxAutoApprovedRisk grant.
    if (risk === "financial") {
      return { allowed: false, requiresConfirmation: true, reason: "Financial actions always require explicit confirmation." };
    }
    const maxRisk = permission.maxAutoApprovedRisk ?? "routine";
    if (riskOrder[risk] > riskOrder[maxRisk]) {
      return { allowed: false, requiresConfirmation: true, reason: `Risk level '${risk}' exceeds the automatic approval limit.` };
    }
    return { allowed: true, requiresConfirmation: false, reason: "Allowed by the user's tool permission." };
  }
}
