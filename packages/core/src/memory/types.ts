export type MemoryCategory = "preference" | "fact" | "goal" | "project" | "decision" | "person";

export interface MemoryRecord {
  id: string;
  userId: string;
  content: string;
  category: MemoryCategory;
  createdAt: string;
  updatedAt: string;
  source?: string;
}

export interface CreateMemoryInput {
  id: string;
  userId: string;
  content: string;
  category: MemoryCategory;
  source?: string;
}

export interface MemoryStore {
  create(input: CreateMemoryInput): Promise<MemoryRecord>;
  get(userId: string, id: string): Promise<MemoryRecord | undefined>;
  list(userId: string): Promise<MemoryRecord[]>;
  update(userId: string, id: string, content: string): Promise<MemoryRecord | undefined>;
  delete(userId: string, id: string): Promise<boolean>;
  search(userId: string, query: string): Promise<MemoryRecord[]>;
  /** Export all records for a user as plaintext MemoryRecords. Sensitive: caller must authorize. */
  exportRecords(userId: string): Promise<MemoryRecord[]>;
  /** Import records for a user. Records are validated and stored encrypted. Returns imported records. */
  importRecords(userId: string, records: readonly CreateMemoryInput[]): Promise<MemoryRecord[]>;
}
