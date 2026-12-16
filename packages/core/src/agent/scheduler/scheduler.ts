import { EventEmitter } from "node:events";
import { CronJob } from "cron";
import type {
  ScheduledTask,
  TaskStatus,
  RecurrencePattern,
  TaskExecutionResult,
  SchedulerConfig,
  SchedulerStats,
} from "./types.js";

/** Default scheduler configuration. */
const DEFAULT_CONFIG: Required<SchedulerConfig> = {
  maxConcurrentTasks: 5,
  defaultTimezone: "UTC",
  persistTasks: true,
  persistencePath: "./data/tasks.json",
  maxTasksPerUser: 50,
  defaultMaxRetries: 3,
  defaultTimeoutMs: 5 * 60 * 1000, // 5 minutes
};

/** Task scheduler with cron-like scheduling and persistence. */
export class TaskScheduler extends EventEmitter {
  private tasks = new Map<string, ScheduledTask>();
  private runningTasks = new Map<string, { abortController: AbortController; startTime: number }>();
  private config: Required<SchedulerConfig>;
  private running = false;
  private cronJobs = new Map<string, any>(); // cron job references

  constructor(config: Partial<SchedulerConfig> = {}) {
    super();
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /** Start the scheduler. */
  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;

    // Load persisted tasks
    await this.loadTasks();

    // Schedule all enabled tasks
    for (const task of this.tasks.values()) {
      if (task.enabled && task.status !== "cancelled") {
        await this.scheduleTask(task);
      }
    }

    // Start cleanup interval
    this.startCleanupInterval();
  }

  /** Stop the scheduler. */
  async stop(): Promise<void> {
    this.running = false;

    // Cancel all running tasks
    for (const [taskId, { abortController }] of this.runningTasks) {
      abortController.abort();
    }
    this.runningTasks.clear();

    // Stop all cron jobs
    for (const [, job] of this.cronJobs) {
      job.stop();
    }
    this.cronJobs.clear();
  }

  /** Create a new scheduled task. */
  async createTask(input: Omit<ScheduledTask, "id" | "createdAt" | "updatedAt" | "failureCount" | "nextRunAt">): Promise<ScheduledTask> {
    const id = `task_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const now = new Date().toISOString();

    const task: ScheduledTask = {
      ...input,
      id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: "pending",
      failureCount: 0,
      lastRunAt: undefined,
      nextRunAt: this.calculateNextRun(input.recurrence),
    };

    this.tasks.set(task.id, task);

    if (task.enabled) {
      await this.scheduleTask(task);
    }

    await this.persistTasks();
    this.emit("taskCreated", task);
    return task;
  }

  /** Get a task by ID. */
  async getTask(id: string): Promise<ScheduledTask | undefined> {
    return this.tasks.get(id);
  }

  /** Update a task. */
  async updateTask(id: string, updates: Partial<ScheduledTask>): Promise<ScheduledTask | undefined> {
    const task = this.tasks.get(id);
    if (!task) return undefined;

    const updated = {
      ...task,
      ...updates,
      updatedAt: new Date().toISOString(),
      nextRunAt: updates.recurrence ? this.calculateNextRun(updates.recurrence) : task.nextRunAt,
    };

    this.tasks.set(id, updated);

    // Reschedule if recurrence changed
    if (updates.recurrence || updates.enabled !== undefined) {
      await this.unscheduleTask(id);
      if (updated.enabled) {
        await this.scheduleTask(updated);
      }
    }

    await this.persistTasks();
    this.emit("taskUpdated", updated);
    return updated;
  }

  /** Delete a task. */
  async deleteTask(id: string): Promise<boolean> {
    const task = this.tasks.get(id);
    if (!task) return false;

    await this.unscheduleTask(id);
    this.tasks.delete(id);
    await this.persistTasks();
    this.emit("taskDeleted", id);
    return true;
  }

  /** Enable a task. */
  async enableTask(id: string): Promise<boolean> {
    const task = this.tasks.get(id);
    if (!task) return false;

    task.enabled = true;
    task.updatedAt = new Date().toISOString();
    task.nextRunAt = this.calculateNextRun(task.recurrence);
    await this.scheduleTask(task);
    await this.persistTasks();
    return true;
  }

  /** Disable a task. */
  async disableTask(id: string): Promise<boolean> {
    const task = this.tasks.get(id);
    if (!task) return false;

    task.enabled = false;
    task.updatedAt = new Date().toISOString();
    await this.unscheduleTask(id);
    await this.persistTasks();
    return true;
  }

  /** Run a task immediately. */
  async runTaskNow(id: string): Promise<{ success: boolean; result?: unknown; error?: string }> {
    const task = this.tasks.get(id);
    if (!task) return { success: false, error: "Task not found" };

    try {
      await this.executeTask(task);
      return { success: true, result: task.lastResult };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  /** Get all tasks. */
  getAllTasks(): ScheduledTask[] {
    return Array.from(this.tasks.values());
  }

  /** Get tasks by status. */
  getTasksByStatus(status: TaskStatus): ScheduledTask[] {
    return Array.from(this.tasks.values()).filter((t) => t.status === status);
  }

  /** Get scheduler statistics. */
  getStats(): SchedulerStats {
    const tasks = Array.from(this.tasks.values());
    return {
      totalTasks: tasks.length,
      scheduled: tasks.filter((t) => t.status === "scheduled").length,
      running: tasks.filter((t) => t.status === "running").length,
      completed: tasks.filter((t) => t.status === "completed").length,
      failed: tasks.filter((t) => t.status === "failed").length,
      cancelled: tasks.filter((t) => t.status === "cancelled").length,
      paused: tasks.filter((t) => t.status === "paused").length,
      nextRunAt: this.getNextRunTime(),
    };
  }

  /** Pause a task. */
  async pauseTask(id: string): Promise<boolean> {
    const task = this.tasks.get(id);
    if (!task) return false;

    task.status = "paused";
    task.updatedAt = new Date().toISOString();
    await this.unscheduleTask(id);
    await this.persistTasks();
    return true;
  }

  /** Resume a paused task. */
  async resumeTask(id: string): Promise<boolean> {
    const task = this.tasks.get(id);
    if (!task) return false;

    task.status = "pending";
    task.updatedAt = new Date().toISOString();
    task.nextRunAt = this.calculateNextRun(task.recurrence);
    await this.scheduleTask(task);
    await this.persistTasks();
    return true;
  }

  /** Get next scheduled run time across all tasks. */
  private getNextRunTime(): string | undefined {
    const nextRuns = Array.from(this.tasks.values())
      .filter((t): t is ScheduledTask => t.enabled && typeof t.nextRunAt === "string")
      .map((t) => {
        const nextRunAt = t.nextRunAt;
        return nextRunAt ? new Date(nextRunAt).getTime() : -1;
      })
      .filter((t): t is number => t >= 0)
      .sort((a, b) => a - b);

    if (nextRuns.length === 0) return undefined;
    return new Date(nextRuns[0]!).toISOString();
  }

  /** Schedule a task based on its recurrence pattern. */
  private async scheduleTask(task: ScheduledTask): Promise<void> {
    if (!task.enabled || task.status === "cancelled") return;

  try {
      const cronExpression = this.recurrenceToCron(task.recurrence);
      if (!cronExpression) {
        // One-time task
        const at = (task.recurrence as any).at;
        if (at) {
          const delay = new Date(at).getTime() - Date.now();
          if (delay > 0) {
            setTimeout(() => this.executeTask(task), delay);
          } else {
            // Time has passed, execute immediately
            this.executeTask(task);
          }
        }
        return;
      }

      const job = new CronJob(cronExpression, () => this.executeTask(task), null, true, this.config.defaultTimezone);
      this.cronJobs.set(task.id, job);
      job.start();
    } catch (error) {
      console.error(`Failed to schedule task ${task.id}:`, error);
      task.status = "failed";
      task.lastError = error instanceof Error ? error.message : String(error);
      task.failureCount++;
      this.emit("taskFailed", { task, error });
    }
  }

  /** Unschedule a task. */
  private async unscheduleTask(id: string): Promise<void> {
    const job = this.cronJobs.get(id);
    if (job) {
      job.stop();
      this.cronJobs.delete(id);
    }
  }

  /** Execute a task. */
  private async executeTask(task: ScheduledTask): Promise<void> {
    if (this.runningTasks.size >= this.config.maxConcurrentTasks) {
      // Re-queue for later
      setTimeout(() => this.executeTask(task), 1000);
      return;
    }

    const abortController = new AbortController();
    const startTime = Date.now();
    this.runningTasks.set(task.id, { abortController, startTime: Date.now() });

    task.status = "running";
    task.updatedAt = new Date().toISOString();
    this.emit("taskStarted", task);

    try {
      // Execute the tool - this would integrate with the agent runtime
      // For now, we'll simulate execution
      const result = await this.executeTool(task.tool, task.arguments);

      task.status = "completed";
      task.lastRunAt = new Date().toISOString();
      task.completedAt = new Date().toISOString();
      task.lastResult = result;
      task.lastError = undefined;
      task.failureCount = 0;
      task.nextRunAt = this.calculateNextRun(task.recurrence);
      task.updatedAt = new Date().toISOString();

      await this.persistTasks();
      this.emit("taskCompleted", { task, result: { success: true, output: result } });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      task.status = "failed";
      task.lastRunAt = new Date().toISOString();
      task.lastError = errorMessage;
      task.failureCount++;

      if (task.failureCount >= task.maxFailures) {
        task.enabled = false;
        this.emit("taskDisabled", task);
      }

      task.nextRunAt = this.calculateNextRun(task.recurrence);
      task.updatedAt = new Date().toISOString();

      await this.persistTasks();
      this.emit("taskFailed", { task, error: errorMessage });
    } finally {
      this.runningTasks.delete(task.id);
      this.emit("taskCompleted", { task, success: task.status === "completed" });
    }
  }

  /** Execute a tool - placeholder for actual tool execution. */
  private async executeTool(toolName: string, args: Record<string, unknown>): Promise<unknown> {
    // This would integrate with the actual tool registry
    // For now, return a mock result
    return { executed: true, tool: toolName, args };
  }

  /** Convert recurrence pattern to cron expression. */
  private recurrenceToCron(pattern: RecurrencePattern): string | null {
    switch (pattern.type) {
      case "once":
        return null; // Handled separately

      case "interval": {
        const minutes = Math.floor(pattern.intervalMs / 60000);
        return `*/${Math.max(1, minutes)} * * * *`;
      }

      case "cron":
        return pattern.expression;

      case "daily": {
        const [hours, minutes] = pattern.at.split(":").map(Number);
        return `${minutes} ${hours} * * *`;
      }

      case "weekly": {
        const [hours, minutes] = pattern.at.split(":").map(Number);
        return `${minutes} ${hours} * * ${pattern.dayOfWeek}`;
      }

      case "monthly": {
        const [hours, minutes] = pattern.at.split(":").map(Number);
        return `${minutes} ${hours} ${pattern.dayOfMonth} * *`;
      }

      default:
        return null;
    }
  }

  private calculateNextRun(pattern: RecurrencePattern): string | undefined {
    const now = new Date();

    switch (pattern.type) {
      case "once": {
        return pattern.at;
      }

      case "interval": {
        const next = new Date(Date.now() + (pattern as any).intervalMs);
        return next.toISOString();
      }

      case "cron": {
        // Would use cron-parser in production
        return new Date(Date.now() + 60000).toISOString(); // Approximate
      }

      case "daily": {
        const timeParts = ((pattern as any).at || "00:00").split(":");
        const hours = Number(timeParts[0] || 0);
        const minutes = Number(timeParts[1] || 0);
        const next = new Date();
        next.setHours(hours, minutes, 0, 0);
        if (next <= now) next.setDate(next.getDate() + 1);
        return next.toISOString();
      }

      case "weekly": {
        const timeParts = ((pattern as any).at || "00:00").split(":");
        const hours = Number(timeParts[0] || 0);
        const minutes = Number(timeParts[1] || 0);
        const next = new Date();
        next.setHours(hours, minutes, 0, 0);
        const daysUntil = (pattern.dayOfWeek - next.getDay() + 7) % 7 || 7;
        next.setDate(next.getDate() + daysUntil);
        return next.toISOString();
      }

      case "monthly": {
        const timeParts = ((pattern as any).at || "00:00").split(":");
        const hours = Number(timeParts[0] || 0);
        const minutes = Number(timeParts[1] || 0);
        const next = new Date();
        next.setDate((pattern as any).dayOfMonth);
        next.setHours(hours, minutes, 0, 0);
        if (next <= now) next.setMonth(next.getMonth() + 1);
        return next.toISOString();
      }

      default:
        return undefined;
    }
  }

  /** Persist tasks to disk. */
  private async persistTasks(): Promise<void> {
    if (!this.config.persistTasks || !this.config.persistencePath) return;

    try {
      const { writeFile } = await import("node:fs/promises");
      const { dirname } = await import("node:path");
      const { mkdir } = await import("node:fs/promises");

      const data = Array.from(this.tasks.values());
      const path = this.config.persistencePath;
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, JSON.stringify(data, null, 2), "utf8");
    } catch (error) {
      console.error("Failed to persist tasks:", error);
    }
  }

  /** Load tasks from disk. */
  private async loadTasks(): Promise<void> {
    if (!this.config.persistTasks || !this.config.persistencePath) return;

    try {
      const { readFile } = await import("node:fs/promises");
      const data = await readFile(this.config.persistencePath, "utf8");
      const tasks = JSON.parse(data) as ScheduledTask[];
      for (const task of tasks) {
        this.tasks.set(task.id, task);
      }
    } catch (error) {
      // File might not exist yet
    }
  }

  /** Start cleanup interval for old completed/failed tasks. */
  private startCleanupInterval(): void {
    setInterval(() => {
      for (const [id, task] of this.tasks) {
        if (
          (task.status === "completed" || task.status === "failed") &&
          task.completedAt &&
          new Date(task.completedAt!) < new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
        ) {
          this.tasks.delete(id);
        }
      }
      this.persistTasks();
    }, 24 * 60 * 60 * 1000); // Daily
  }
}

/** Create a task scheduler with default configuration. */
export function createTaskScheduler(config?: Partial<SchedulerConfig>): TaskScheduler {
  return new TaskScheduler(config);
}