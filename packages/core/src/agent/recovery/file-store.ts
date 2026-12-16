import { join } from "node:path";
import type { OperationState, OperationCheckpoint, OperationStore } from "./types.js";
import { readOperationSnapshot, updateOperationSnapshot } from "./snapshot-store.js";
export class FileOperationStore implements OperationStore {
  private checkpoints = new Map<string, OperationCheckpoint[]>();
  constructor(private readonly filePath: string) {}
  async save(operation: OperationState): Promise<void> {
    await updateOperationSnapshot(this.filePath, (operations) => {
      const index = operations.findIndex((entry) => entry.id === operation.id);
      const next = [...operations];
      if (index === -1) next.push({ ...operation });
      else next[index] = { ...operation };
      return next;
    });
  }
  async load(id: string): Promise<OperationState | undefined> {
    const operation = (await readOperationSnapshot(this.filePath)).find((entry) => entry.id === id);
    return operation ? { ...operation } : undefined;
  }
  async query(filter?: Partial<OperationState>): Promise<OperationState[]> {
    const operations = await readOperationSnapshot(this.filePath);
    return operations.filter((operation) => !filter || Object.entries(filter).every(
      ([key, value]) => (operation as unknown as Record<string, unknown>)[key] === value,
    )).map((operation) => ({ ...operation }));
  }
  async delete(id: string): Promise<void> {
    await updateOperationSnapshot(this.filePath, (operations) => operations.filter((operation) => operation.id !== id));
    this.checkpoints.delete(id);
  }
  async saveCheckpoint(checkpoint: OperationCheckpoint): Promise<void> {
    const checkpoints = this.checkpoints.get(checkpoint.operationId) ?? [];
    checkpoints.push({ ...checkpoint });
    this.checkpoints.set(checkpoint.operationId, checkpoints);
  }
  async loadCheckpoints(operationId: string): Promise<OperationCheckpoint[]> {
    return this.checkpoints.get(operationId)?.map((checkpoint) => ({ ...checkpoint })) ?? [];
  }
}
export function createFileOperationStore(dataDir: string): FileOperationStore {
  return new FileOperationStore(join(dataDir, "operations.json"));
}
