import type { ToolDefinition } from "../../providers/types.js";

/** Types of recoverable operations. */
export type OperationType =
  | "tool_execution"
  | "file_operation"
  | "browser_action"
  | "shell_command"
  | "api_call"
  | "plan_execution"
  | "custom";

/** State of a recoverable operation. */
export interface OperationState {
  /** Unique identifier for this operation. */
  id: string;
  /** Type of operation. */
  type: OperationType;
  /** Human-readable description. */
  description: string;
  /** Tool name if this is a tool execution. */
  toolName?: string;
  /** Arguments passed to the operation. */
  arguments?: Record<string, unknown>;
  /** Current state of the operation. */
  status: "pending" | "running" | "completed" | "failed" | "interrupted" | "recovering" | "cancelled";
  /** When the operation was started. */
  startedAt: string;
  /** When the operation was last updated. */
  updatedAt: string;
  /** When the operation completed (success or failure). */
  completedAt?: string;
  /** Error message if the operation failed. */
  error?: string;
  /** Result of the operation if completed. */
  result?: unknown;
  /** Number of retry attempts. */
  retryCount: number;
  /** Maximum number of retries allowed. */
  maxRetries: number;
  /** Whether the operation can be retried. */
  retryable: boolean;
  /** Additional metadata. */
  metadata?: Record<string, unknown>;
}

/** Checkpoint for operation recovery. */
export interface OperationCheckpoint {
  /** Operation ID this checkpoint belongs to. */
  operationId: string;
  /** Step index in the operation. */
  stepIndex: number;
  /** Serialized state at this checkpoint. */
  state: Record<string, unknown>;
  /** When the checkpoint was created. */
  createdAt: string;
}

/** Configuration for operation recovery. */
export interface RecoveryConfig {
  /** Maximum number of operations to track. */
  maxOperations: number;
  /** How long to keep completed/failed operations (ms). */
  retentionMs: number;
  /** Interval to clean up old operations (ms). */
  cleanupIntervalMs: number;
  /** Default maximum retries for operations. */
  defaultMaxRetries: number;
  /** Default timeout for operations (ms). */
  defaultTimeoutMs: number;
  /** Whether to enable automatic recovery on startup. */
  autoRecoverOnStartup: boolean;
}

/** Partial config for creating a recovery manager. */
export interface PartialRecoveryConfig {
  maxOperations?: number;
  retentionMs?: number;
  cleanupIntervalMs?: number;
  defaultMaxRetries?: number;
  defaultTimeoutMs?: number;
  autoRecoverOnStartup?: boolean;
}

/** Result of a recovery attempt. */
export interface RecoveryResult {
  /** Whether recovery was successful. */
  success: boolean;
  /** The operation that was recovered. */
  operationId: string;
  /** New operation ID if a new operation was created. */
  newOperationId?: string;
  /** Error message if recovery failed. */
  error?: string;
  /** Whether the operation was resumed from a checkpoint. */
  resumedFromCheckpoint?: boolean;
}

/** Event types for operation lifecycle. */
export type OperationEventType =
  | "started"
  | "checkpoint"
  | "completed"
  | "failed"
  | "interrupted"
  | "retrying"
  | "recovered"
  | "cancelled";

/** Event emitted during operation lifecycle. */
export interface OperationEvent {
  type: OperationEventType;
  operationId: string;
  timestamp: string;
  data?: Record<string, unknown>;
}

/** Interface for operation persistence. */
export interface OperationStore {
  /** Save an operation state. */
  save(operation: OperationState): Promise<void>;
  /** Load an operation by ID. */
  load(id: string): Promise<OperationState | undefined>;
  /** Load all operations matching a filter. */
  query(filter?: Partial<OperationState>): Promise<OperationState[]>;
  /** Delete an operation. */
  delete(id: string): Promise<void>;
  /** Save a checkpoint. */
  saveCheckpoint(checkpoint: OperationCheckpoint): Promise<void>;
  /** Load checkpoints for an operation. */
  loadCheckpoints(operationId: string): Promise<OperationCheckpoint[]>;
}