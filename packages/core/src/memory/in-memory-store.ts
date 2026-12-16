import type { CreateMemoryInput, MemoryRecord, MemoryStore } from "./types.js";

/** Volatile implementation for tests and prototypes; not durable storage. */
export class InMemoryMemoryStore implements MemoryStore {
  private readonly records = new Map<string, MemoryRecord>();
  private readonly now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  async create(input: CreateMemoryInput): Promise<MemoryRecord> {
    const key = this.key(input.userId, input.id);
    if (this.records.has(key)) throw new Error("A memory with this ID already exists for this user.");
    if (!input.content.trim()) throw new TypeError("Memory content cannot be empty.");
    const timestamp = this.now().toISOString();
    const record: MemoryRecord = {
      id: input.id,
      userId: input.userId,
      content: input.content.trim(),
      category: input.category,
      createdAt: timestamp,
      updatedAt: timestamp,
      ...(input.source === undefined ? {} : { source: input.source }),
    };
    this.records.set(key, record);
    return { ...record };
  }

  async get(userId: string, id: string): Promise<MemoryRecord | undefined> {
    const record = this.records.get(this.key(userId, id));
    return record ? { ...record } : undefined;
  }

  async list(userId: string): Promise<MemoryRecord[]> {
    return [...this.records.values()]
      .filter((record) => record.userId === userId)
      .map((record) => ({ ...record }));
  }

  async update(userId: string, id: string, content: string): Promise<MemoryRecord | undefined> {
    if (!content.trim()) throw new TypeError("Memory content cannot be empty.");
    const key = this.key(userId, id);
    const current = this.records.get(key);
    if (!current) return undefined;
    const updated: MemoryRecord = {
      ...current,
      content: content.trim(),
      updatedAt: this.now().toISOString(),
    };
    this.records.set(key, updated);
    return { ...updated };
  }

  async delete(userId: string, id: string): Promise<boolean> {
    return this.records.delete(this.key(userId, id));
  }

  async search(userId: string, query: string): Promise<MemoryRecord[]> {
    const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [];
    return [...this.records.values()]
      .filter((record) => record.userId === userId)
      .filter((record) => {
        const text = record.content.toLocaleLowerCase();
        return terms.every((term) => text.includes(term));
      })
      .map((record) => ({ ...record }));
  }

  async exportRecords(userId: string): Promise<MemoryRecord[]> {
    return this.list(userId);
  }

  async importRecords(userId: string, records: readonly CreateMemoryInput[]): Promise<MemoryRecord[]> {
    const imported: MemoryRecord[] = [];
    for (const input of records) {
      if (input.userId !== userId) throw new TypeError("Imported record userId must match the target user.");
      if (!input.content.trim()) throw new TypeError("Memory content cannot be empty.");
      const timestamp = this.now().toISOString();
      const existing = this.records.get(this.key(userId, input.id));
      const record: MemoryRecord = {
        id: input.id,
        userId,
        content: input.content.trim(),
        category: input.category,
        createdAt: existing?.createdAt ?? timestamp,
        updatedAt: timestamp,
        ...(input.source === undefined ? {} : { source: input.source }),
      };
      this.records.set(this.key(userId, input.id), record);
      imported.push({ ...record });
    }
    return imported;
  }

  private key(userId: string, id: string): string {
    return `${userId}\u0000${id}`;
  }
}
