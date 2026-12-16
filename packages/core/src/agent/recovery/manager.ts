import { EventEmitter } from "node:events";
import type {
  OperationState,
  OperationCheckpoint,
  RecoveryConfig,
  PartialRecoveryConfig,
  RecoveryResult,
  OperationEvent,
  OperationEventType,
  OperationStore,
  OperationType,
} from "./types.js";
import type { ComputerController, ComputerWindow } from "../../computer/index.js";

/** In-memory implementation of OperationStore. */
export class InMemoryOperationStore implements OperationStore {
  private operations = new Map<string, OperationState>();
  private checkpoints = new Map<string, OperationCheckpoint[]>(); // operationId -> checkpoints

  async save(operation: OperationState): Promise<void> {
    this.operations.set(operation.id, { ...operation });
  }

  async load(id: string): Promise<OperationState | undefined> {
    const op = this.operations.get(id);
    return op ? { ...op } : undefined;
  }

  async query(filter?: Partial<OperationState>): Promise<OperationState[]> {
    const results: OperationState[] = [];
    for (const op of this.operations.values()) {
      let match = true;
      if (filter) {
        for (const [key, value] of Object.entries(filter)) {
          if ((op as any)[key] !== value) {
            match = false;
            break;
          }
        }
      }
      if (match) results.push({ ...op });
    }
    return results;
  }

  async delete(id: string): Promise<void> {
    this.operations.delete(id);
    this.checkpoints.delete(id);
  }

  async saveCheckpoint(checkpoint: OperationCheckpoint): Promise<void> {
    const checkpoints = this.checkpoints.get(checkpoint.operationId) || [];
    checkpoints.push({ ...checkpoint });
    this.checkpoints.set(checkpoint.operationId, checkpoints);
  }

  async loadCheckpoints(operationId: string): Promise<OperationCheckpoint[]> {
    return this.checkpoints.get(operationId)?.map(c => ({ ...c })) || [];
  }
}

/** Recovery manager for tracking and recovering operations. */
export class RecoveryManager extends EventEmitter {
  private store: OperationStore;
  private config: Required<RecoveryConfig>;
  private cleanupTimer?: NodeJS.Timeout;
  private running = false;
  private computerController?: ComputerController;

  constructor(config: PartialRecoveryConfig = {}, store?: OperationStore) {
    super();
    this.store = store ?? new InMemoryOperationStore();
    this.config = {
      maxOperations: config.maxOperations ?? 1000,
      retentionMs: config.retentionMs ?? 24 * 60 * 60 * 1000, // 24 hours
      cleanupIntervalMs: config.cleanupIntervalMs ?? 60 * 60 * 1000, // 1 hour
      defaultMaxRetries: config.defaultMaxRetries ?? 3,
      defaultTimeoutMs: config.defaultTimeoutMs ?? 5 * 60 * 1000, // 5 minutes
      autoRecoverOnStartup: config.autoRecoverOnStartup ?? true,
    };
  }

  /** Set the computer controller for window validation. */
  setComputerController(controller: ComputerController): void {
    this.computerController = controller;
  }

  /** Validate if a window exists. */
  async validateWindow(windowId: string): Promise<boolean> {
    if (!this.computerController) {
      // A window-bound recovery cannot be validated without its native controller.
      return false;
    }
    try {
      const windows = await this.computerController.listWindows({} as any);
      return windows.some((w: ComputerWindow) => w.id === windowId);
    } catch {
      // A failed window query is not evidence that the target still exists.
      return false;
    }
  }

  /** Start the recovery manager. */
  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;

    // Start cleanup timer
    this.cleanupTimer = setInterval(() => this.cleanup(), this.config.cleanupIntervalMs);

    // Auto-recover on startup
    if (this.config.autoRecoverOnStartup) {
      await this.recoverInterruptedOperations();
    }
  }

  /** Stop the recovery manager. */
  async stop(): Promise<void> {
    this.running = false;
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
  }

  /** Start tracking a new operation. */
  async startOperation(
    type: OperationType,
    description: string,
    options: {
      toolName?: string;
      arguments?: Record<string, unknown>;
      maxRetries?: number;
      timeoutMs?: number;
      retryable?: boolean;
      metadata?: Record<string, unknown>;
    } = {}
  ): Promise<string> {
    const id = `op_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const now = new Date().toISOString();

    const operation: OperationState = {
      id,
      type,
      description,
      toolName: options.toolName,
      arguments: options.arguments,
      status: "pending",
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      retryCount: 0,
      maxRetries: options.maxRetries ?? this.config.defaultMaxRetries,
      retryable: options.retryable ?? true,
      metadata: options.metadata,
    };

    await this.store.save(operation);
    this.emitEvent({ type: "started", operationId: id, timestamp: new Date().toISOString() });
    return id;
  }

  /** Update operation status. */
  async updateOperation(
    id: string,
    updates: Partial<Pick<OperationState, "status" | "result" | "error" | "retryCount">>
  ): Promise<void> {
    const operation = await this.store.load(id);
    if (!operation) throw new Error(`Operation ${id} not found`);

    const updated = {
      ...operation,
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    if (updates.status === "completed" || updates.status === "failed") {
      updated.completedAt = new Date().toISOString();
    }

    await this.store.save(updated);
    this.emitEvent({
      type: updates.status === "completed" ? "completed" :
        updates.status === "failed" ? "failed" :
          updates.status === "interrupted" ? "interrupted" : "checkpoint",
      operationId: id,
      timestamp: new Date().toISOString(),
      data: updates,
    });
  }

  /** Create a checkpoint for an operation. */
  async createCheckpoint(operationId: string, stepIndex: number, state: Record<string, unknown>): Promise<void> {
    const checkpoint: OperationCheckpoint = {
      operationId,
      stepIndex,
      state,
      createdAt: new Date().toISOString(),
    };
    await this.store.saveCheckpoint(checkpoint);
    this.emitEvent({
      type: "checkpoint",
      operationId,
      timestamp: new Date().toISOString(),
      data: { stepIndex, state },
    });
  }

  /** Get the latest checkpoint for an operation. */
  async getLatestCheckpoint(operationId: string): Promise<OperationCheckpoint | undefined> {
    const checkpoints = await this.store.loadCheckpoints(operationId);
    if (checkpoints.length === 0) return undefined;
    return checkpoints.reduce((latest, current) =>
      new Date(current.createdAt) > new Date(latest.createdAt) ? current : latest
    );
  }

  /** Retry a failed operation. */
  async retryOperation(operationId: string): Promise<RecoveryResult> {
    const operation = await this.store.load(operationId);
    if (!operation) {
      return { success: false, operationId, error: "Operation not found" };
    }

    if (operation.status !== "failed" && operation.status !== "interrupted") {
      return { success: false, operationId, error: "Operation is not in a retryable state" };
    }

    if (!operation.retryable) {
      return { success: false, operationId, error: "Operation is not marked as retryable" };
    }

    if (operation.retryCount >= operation.maxRetries) {
      return { success: false, operationId, error: "Max retries exceeded" };
    }

    // Check for stale window if operation has windowId in metadata
    if (operation.metadata?.windowId) {
      const windowExists = await this.validateWindow(operation.metadata.windowId as string);
      if (!windowExists) {
        await this.updateOperation(operationId, {
          status: "failed",
          error: `Window ${operation.metadata.windowId} no longer exists`
        });
        this.emitEvent({
          type: "failed",
          operationId,
          timestamp: new Date().toISOString(),
          data: { error: `Stale window detected: ${operation.metadata.windowId}` },
        });
        return {
          success: false,
          operationId,
          error: `Window no longer exists: ${operation.metadata.windowId}`
        };
      }
    }

    // Try to resume from latest checkpoint
    const checkpoint = await this.getLatestCheckpoint(operationId);
    if (checkpoint) {
      // Create a new operation resumed from checkpoint
      const newId = `op_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      const newOperation: OperationState = {
        ...operation,
        id: newId,
        status: "pending",
        retryCount: operation.retryCount + 1,
        startedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        metadata: {
          ...operation.metadata,
          recoveredFrom: operation.id,
          checkpointStepIndex: checkpoint.stepIndex,
        },
      };

      await this.store.save(newOperation);
      this.emitEvent({
        type: "recovered",
        operationId: newId,
        timestamp: new Date().toISOString(),
        data: { originalId: operationId, checkpointStep: checkpoint.stepIndex },
      });

      return {
        success: true,
        operationId: newId,
        newOperationId: newId,
        resumedFromCheckpoint: true,
      };
    }

    // No checkpoint, just retry the operation
    await this.updateOperation(operationId, { status: "pending", retryCount: operation.retryCount + 1 });
    return { success: true, operationId, resumedFromCheckpoint: false };
  }

  /** Recover all interrupted operations on startup. */
  async recoverInterruptedOperations(): Promise<RecoveryResult[]> {
    const operations = await this.store.query({ status: "interrupted" });
    const results: RecoveryResult[] = [];

    for (const op of operations) {
      const result = await this.retryOperation(op.id);
      results.push(result);
    }

    // Also check for operations that were running but didn't complete
    const runningOps = await this.store.query({ status: "running" });
    for (const op of runningOps) {
      const result = await this.retryOperation(op.id);
      results.push(result);
    }

    return results;
  }

  /** Get operation by ID. */
  async getOperation(id: string): Promise<OperationState | undefined> {
    return this.store.load(id);
  }

  /** List operations with optional filter. */
  async listOperations(filter?: Partial<OperationState>): Promise<OperationState[]> {
    return this.store.query(filter);
  }

  /** Cancel an operation. */
  async cancelOperation(id: string): Promise<void> {
    await this.updateOperation(id, { status: "cancelled" as const });
    this.emitEvent({ type: "cancelled", operationId: id, timestamp: new Date().toISOString() });
  }

  /** Clean up old operations. */
  private async cleanup(): Promise<void> {
    const cutoff = new Date(Date.now() - this.config.retentionMs).toISOString();
    const oldOperations = await this.store.query({
      completedAt: { $lt: cutoff } as any,
    });

    // Filter for completed or failed operations older than retention
    const toDelete = oldOperations.filter(op =>
      (op.status === "completed" || op.status === "failed") &&
      new Date(op.completedAt!) < new Date(cutoff)
    );

    for (const op of toDelete) {
      const allOps = await this.store.query({});
      if (this.config.maxOperations > 0 && allOps.length >= this.config.maxOperations) {
        await this.store.delete(op.id);
      }
    }
  }

  /** Get statistics about operations. */
  async getStats(): Promise<{
    total: number;
    pending: number;
    running: number;
    completed: number;
    failed: number;
    interrupted: number;
  }> {
    const all = await this.store.query({});
    const stats = {
      total: all.length,
      pending: 0,
      running: 0,
      completed: 0,
      failed: 0,
      interrupted: 0,
    };

    for (const op of all) {
      switch (op.status) {
        case "pending": stats.pending++; break;
        case "running": stats.running++; break;
        case "completed": stats.completed++; break;
        case "failed": stats.failed++; break;
        case "interrupted": stats.interrupted++; break;
      }
    }
    return stats;
  }

  private emitEvent(event: OperationEvent): void {
    this.emit(event.type, event);
  }
}

/** Create a recovery manager with default configuration. */
export function createRecoveryManager(config?: Partial<RecoveryConfig>, store?: OperationStore): RecoveryManager {
  return new RecoveryManager(config ?? {}, store);
}