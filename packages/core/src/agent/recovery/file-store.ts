import { mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { OperationState, OperationCheckpoint, OperationStore } from "./types.js";

/** File-based implementation of OperationStore for CLI persistence. */
export class FileOperationStore implements OperationStore {
  private filePath: string;
  private operations = new Map<string, OperationState>();
  private checkpoints = new Map<string, OperationCheckpoint[]>();
  private loaded = false;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const data = await readFile(this.filePath, "utf8");
      const operations = JSON.parse(data) as OperationState[];
      for (const op of operations) {
        this.operations.set(op.id, op);
      }
    } catch {
      // File might not exist yet
    }
  }

  private async persist(): Promise<void> {
    const data = Array.from(this.operations.values());
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, JSON.stringify(data, null, 2), "utf8");
  }

  async save(operation: OperationState): Promise<void> {
    await this.ensureLoaded();
    this.operations.set(operation.id, { ...operation });
    await this.persist();
  }

  async load(id: string): Promise<OperationState | undefined> {
    await this.ensureLoaded();
    const op = this.operations.get(id);
    return op ? { ...op } : undefined;
  }

  async query(filter?: Partial<OperationState>): Promise<OperationState[]> {
    await this.ensureLoaded();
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
    await this.ensureLoaded();
    this.operations.delete(id);
    this.checkpoints.delete(id);
    await this.persist();
  }

  async saveCheckpoint(checkpoint: OperationCheckpoint): Promise<void> {
    await this.ensureLoaded();
    const checkpoints = this.checkpoints.get(checkpoint.operationId) || [];
    checkpoints.push({ ...checkpoint });
    this.checkpoints.set(checkpoint.operationId, checkpoints);
    // Note: Checkpoints are not persisted to disk in this implementation
    // They are kept in memory for the current session
  }

  async loadCheckpoints(operationId: string): Promise<OperationCheckpoint[]> {
    await this.ensureLoaded();
    return this.checkpoints.get(operationId)?.map(c => ({ ...c })) || [];
  }
}

/** Create a file-based operation store. */
export function createFileOperationStore(dataDir: string): FileOperationStore {
  const filePath = join(dataDir, "operations.json");
  return new FileOperationStore(filePath);
}