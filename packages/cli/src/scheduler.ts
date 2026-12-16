import { createTaskScheduler, TaskScheduler, RecurrencePattern, TaskPriority } from "@buddy/core";
import { homedir } from "node:os";
import { join } from "node:path";

function getCliDataDir(): string {
  const envDir = process.env.BUDDY_DATA_DIR;
  if (envDir) return envDir;
  return join(homedir(), ".buddy", "cli");
}

// Create a singleton scheduler instance for the CLI
let cliScheduler: TaskScheduler | null = null;

export function getCliScheduler(): TaskScheduler {
  if (!cliScheduler) {
    const dataDir = getCliDataDir();
    cliScheduler = createTaskScheduler({
      persistTasks: true,
      persistencePath: join(dataDir, "tasks.json"),
    });
  }
  return cliScheduler;
}

export async function initializeCliScheduler(): Promise<void> {
  const scheduler = getCliScheduler();
  await scheduler.start();
}

export async function shutdownCliScheduler(): Promise<void> {
  if (cliScheduler) {
    await cliScheduler.stop();
    cliScheduler = null;
  }
}

export interface CreateScheduleOptions {
  name: string;
  description: string;
  tool: string;
  arguments: Record<string, unknown>;
  recurrence: RecurrencePattern;
  priority?: TaskPriority;
  maxFailures?: number;
  tags?: string[];
  metadata?: Record<string, unknown>;
}

export async function createSchedule(options: CreateScheduleOptions) {
  const scheduler = getCliScheduler();
  return scheduler.createTask({
    ...options,
    priority: options.priority ?? "normal",
    maxFailures: options.maxFailures ?? 3,
    tags: options.tags ?? [],
    metadata: options.metadata ?? {},
    status: "pending",
    enabled: true,
  });
}

export async function listSchedules() {
  const scheduler = getCliScheduler();
  return scheduler.getAllTasks();
}

export async function runSchedule(id: string) {
  const scheduler = getCliScheduler();
  return scheduler.runTaskNow(id);
}

export async function removeSchedule(id: string) {
  const scheduler = getCliScheduler();
  return scheduler.deleteTask(id);
}

export async function enableSchedule(id: string) {
  const scheduler = getCliScheduler();
  return scheduler.enableTask(id);
}

export async function disableSchedule(id: string) {
  const scheduler = getCliScheduler();
  return scheduler.disableTask(id);
}

export async function getSchedulerStats() {
  const scheduler = getCliScheduler();
  return scheduler.getStats();
}