/** Risk levels for operations requiring confirmation. */
export type ConfirmationRiskLevel = "low" | "medium" | "high" | "critical";

/** Types of actions that may require confirmation. */
export type ConfirmationActionType =
  | "file_delete"
  | "file_move"
  | "file_overwrite"
  | "shell_command"
  | "browser_action"
  | "network_request"
  | "file_download"
  | "system_change"
  | "data_deletion"
  | "permission_change"
  | "custom";

/** Context for a confirmation request. */
export interface ConfirmationContext {
  /** Type of action requiring confirmation. */
  actionType: ConfirmationActionType;
  /** Human-readable description of the action. */
  description: string;
  /** True when the executable permission policy explicitly requires approval. */
  confirmationRequired?: boolean;
  /** Risk level of the action. */
  riskLevel: ConfirmationRiskLevel;
  /** Affected resources (files, URLs, etc.). */
  resources: string[];
  /** Additional metadata. */
  metadata?: Record<string, unknown>;
  /** Whether the action is reversible. */
  reversible: boolean;
  /** Estimated impact severity. */
  impactSeverity: "low" | "medium" | "high" | "critical";
}

/** Result of a confirmation request. */
export interface ConfirmationResult {
  /** Whether the user confirmed the action. */
  confirmed: boolean;
  /** Optional reason for denial. */
  reason?: string;
  /** Timestamp of the decision. */
  timestamp: string;
  /** User ID who made the decision. */
  userId: string;
}

/** Interface for confirmation UI. */
export interface ConfirmationUI {
  /** Request confirmation from the user. */
  requestConfirmation(context: ConfirmationContext): Promise<ConfirmationResult>;
  /** Request confirmation with a custom prompt. */
  requestCustomConfirmation(
    title: string,
    message: string,
    options: { confirmLabel: string; cancelLabel: string; destructive?: boolean }
  ): Promise<boolean>;
}

/** Confirmation policy for automatic decisions. */
export interface ConfirmationPolicy {
  /** Risk levels that require explicit confirmation. */
  requireConfirmationFor: ConfirmationRiskLevel[];
  /** Actions that never require confirmation (whitelist). */
  autoApproveActions: string[];
  /** Actions that are always denied (blacklist). */
  autoDenyActions: string[];
  /** Maximum number of confirmations per session before requiring re-authentication. */
  maxConfirmationsPerSession: number;
  /** Timeout for confirmation requests (ms). */
  confirmationTimeoutMs: number;
}

/** Default confirmation policy. */
export const DEFAULT_CONFIRMATION_POLICY: ConfirmationPolicy = {
  requireConfirmationFor: ["medium", "high", "critical"],
  autoApproveActions: [],
  autoDenyActions: [],
  maxConfirmationsPerSession: 50,
  confirmationTimeoutMs: 30000,
};