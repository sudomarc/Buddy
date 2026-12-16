import type { ToolDefinition } from "../../providers/types.js";

/** Recurrence pattern for scheduled tasks. */
export type RecurrencePattern =
  | { type: "once"; at: string } // ISO timestamp
  | { type: "interval"; intervalMs: number; at?: string } // milliseconds, optional at for backward compatibility
  | { type: "cron"; expression: string; timezone?: string }
  | { type: "daily"; at: string; timezone?: string } // HH:MM
  | { type: "weekly"; dayOfWeek: number; at: string; timezone?: string } // 0=Sunday
  | { type: "monthly"; dayOfMonth: number; at: string; timezone?: string };

/** Task priority levels. */
export type TaskPriority = "low" | "normal" | "high" | "critical";

/** Task status. */
export type TaskStatus =
  | "pending"
  | "scheduled"
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "paused";

/** A scheduled task definition. */
export interface ScheduledTask {
  /** Unique identifier. */
  id: string;
  /** Human-readable name. */
  name: string;
  /** Description of what the task does. */
  description: string;
  /** Tool to execute. */
  tool: string;
  /** Arguments to pass to the tool. */
  arguments: Record<string, unknown>;
  /** Recurrence pattern. */
  recurrence: RecurrencePattern;
  /** Task priority. */
  priority: TaskPriority;
  /** Current status. */
  status: TaskStatus;
  /** When the task was created. */
  createdAt: string;
  /** When the task was last updated. */
  updatedAt: string;
  /** When the task was completed (success or failure). */
  completedAt?: string;
  /** Next scheduled run time. */
  nextRunAt?: string;
  /** Last run time. */
  lastRunAt?: string;
  /** Last run result. */
  lastResult?: unknown;
  /** Last run error. */
  lastError?: string;
  /** Number of consecutive failures. */
  failureCount: number;
  /** Maximum consecutive failures before pausing. */
  maxFailures: number;
  /** Whether the task is enabled. */
  enabled: boolean;
  /** Tags for categorization. */
  tags: string[];
  /** Metadata. */
  metadata?: Record<string, unknown>;
}

/** Task execution result. */
export interface TaskExecutionResult {
  taskId: string;
  success: boolean;
  output?: unknown;
  error?: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
}

/** Scheduler configuration. */
export interface SchedulerConfig {
  /** Maximum concurrent tasks. */
  maxConcurrentTasks: number;
  /** Default timezone for cron expressions. */
  defaultTimezone: string;
  /** Whether to persist tasks to disk. */
  persistTasks: boolean;
  /** Path to persistence file. */
  persistencePath?: string;
  /** Maximum concurrent tasks per user. */
  maxTasksPerUser: number;
  /** Default maximum retries for failed tasks. */
  defaultMaxRetries: number;
  /** Default timeout for task execution (ms). */
  defaultTimeoutMs: number;
}

/** Scheduler statistics. */
export interface SchedulerStats {
  totalTasks: number;
  scheduled: number;
  running: number;
  completed: number;
  failed: number;
  cancelled: number;
  paused: number;
  nextRunAt?: string;
}