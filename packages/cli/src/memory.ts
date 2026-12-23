import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { EncryptedMemoryStore, FileVault, type MemoryCategory, type MemoryRecord } from "@buddy/core";
import { configDir } from "./config/paths.js";
import { appendJournal } from "./presence.js";

/**
 * Palier 2 — Living personal memory.
 *
 * Durable, encrypted at rest (AES-256-GCM via core EncryptedMemoryStore,
 * key in the vault), owned by the user, visible and editable, with
 * correction, forgetting, open-format export/import, and relevance search
 * (accent-insensitive token scoring, not just substring).
 */

export const MEMORY_CATEGORIES: MemoryCategory[] = [
  "preference", "fact", "goal", "project", "decision", "person",
];

const USER_ID = "local-user";

export async function openMemory(env = process.env): Promise<EncryptedMemoryStore> {
  const dir = configDir(env);
  const vault = new FileVault(
    { appName: "buddy" },
    { authPath: join(dir, "memory-vault.json"), dirMode: 0o700, fileMode: 0o600 },
  );
  const store = new EncryptedMemoryStore({
    dataPath: join(dir, "memory.enc.json"),
    vault,
    appName: "buddy",
  });
  await store.initialize();
  return store;
}

function newId(): string {
  return `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export async function remember(
  content: string,
  category: MemoryCategory = "fact",
  source?: string,
  env = process.env,
): Promise<MemoryRecord> {
  const store = await openMemory(env);
  const record = await store.create({
    id: newId(), userId: USER_ID, content: content.trim(), category,
    ...(source ? { source } : {}),
  });
  await appendJournal({ action: "memory remember", result: `[${category}] ${record.content.slice(0, 80)}`, proof: record.id }, env);
  return record;
}

export async function listMemories(category?: MemoryCategory, env = process.env): Promise<MemoryRecord[]> {
  const store = await openMemory(env);
  const all = await store.list(USER_ID);
  return (category ? all.filter((r) => r.category === category) : all)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function normalize(text: string): string {
  return text.toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function tokens(text: string): string[] {
  return normalize(text).split(/[^a-z0-9]+/).filter((t) => t.length > 2);
}

/** Relevance score: exact token > prefix > substring, category/source boost, recency. */
export function relevanceScore(record: MemoryRecord, query: string): number {
  const q = tokens(query);
  if (q.length === 0) return 0;
  const words = tokens(`${record.content} ${record.category} ${record.source ?? ""}`);
  let score = 0;
  for (const term of q) {
    if (words.includes(term)) score += 3;
    else if (words.some((w) => w.startsWith(term) || term.startsWith(w))) score += 2;
    else if (normalize(record.content).includes(term)) score += 1;
  }
  if (score === 0) return 0;
  const ageDays = (Date.now() - Date.parse(record.updatedAt)) / 86_400_000;
  return score + Math.max(0, 1 - ageDays / 90);
}

export async function searchMemories(query: string, limit = 10, env = process.env): Promise<MemoryRecord[]> {
  const all = await listMemories(undefined, env);
  return all
    .map((record) => ({ record, score: relevanceScore(record, query) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.record);
}

export async function correctMemory(id: string, content: string, env = process.env): Promise<MemoryRecord> {
  const store = await openMemory(env);
  const updated = await store.update(USER_ID, id, content.trim());
  if (!updated) throw new Error(`No memory '${id}'.`);
  await appendJournal({ action: "memory correct", result: updated.content.slice(0, 80), proof: id }, env);
  return updated;
}

export async function forgetMemory(idOrQuery: string, env = process.env): Promise<MemoryRecord> {
  const store = await openMemory(env);
  let record = await store.get(USER_ID, idOrQuery);
  if (!record) {
    const matches = await searchMemories(idOrQuery, 5, env);
    if (matches.length === 0) throw new Error(`Nothing to forget matching '${idOrQuery}'.`);
    if (matches.length > 1 && relevanceScore(matches[0]!, idOrQuery) === relevanceScore(matches[1]!, idOrQuery)) {
      throw new Error(
        `Several memories match '${idOrQuery}': ${matches.map((m) => m.id).join(", ")}. Forget by id.`,
      );
    }
    record = matches[0];
  }
  await store.delete(USER_ID, record!.id);
  await appendJournal({ action: "memory forget", result: record!.content.slice(0, 80), proof: record!.id }, env);
  return record!;
}

export async function exportMemories(env = process.env): Promise<string> {
  const store = await openMemory(env);
  const records = await store.exportRecords(USER_ID);
  return JSON.stringify({ format: "buddy-memory", version: 1, exportedAt: new Date().toISOString(), records }, null, 2);
}

export async function importMemories(json: string, env = process.env): Promise<number> {
  const parsed = JSON.parse(json) as { format?: string; records?: unknown[] };
  if (parsed.format !== "buddy-memory" || !Array.isArray(parsed.records)) {
    throw new Error("Not a buddy-memory export file.");
  }
  const store = await openMemory(env);
  const inputs = parsed.records.map((raw) => {
    const r = raw as Partial<MemoryRecord>;
    if (!r.content || !r.category || !MEMORY_CATEGORIES.includes(r.category)) {
      throw new Error("Invalid memory record in import file.");
    }
    return {
      id: typeof r.id === "string" && r.id ? r.id : newId(),
      userId: USER_ID,
      content: r.content,
      category: r.category,
      ...(r.source ? { source: r.source } : {}),
    };
  });
  const imported = await store.importRecords(USER_ID, inputs);
  await appendJournal({ action: "memory import", result: `${imported.length} record(s)` }, env);
  return imported.length;
}

export function formatMemory(record: MemoryRecord): string {
  return `${record.id}  [${record.category}]${record.source ? ` (${record.source})` : ""}  ${record.content}`;
}

export async function memoryProfile(env = process.env): Promise<string> {
  const all = await listMemories(undefined, env);
  if (all.length === 0) return "Memory is empty. Teach Buddy: buddy memory add <fact>";
  const sections: string[] = [`BUDDY memory — ${all.length} record(s), encrypted at rest, yours.`];
  for (const category of MEMORY_CATEGORIES) {
    const items = all.filter((r) => r.category === category);
    if (items.length === 0) continue;
    sections.push(`\n${category}s:\n${items.map((r) => `  - ${formatMemory(r)}`).join("\n")}`);
  }
  return sections.join("\n");
}

/**
 * Discretion rule: only the few memories relevant to this prompt enter the
 * model context, capped, never the whole memory.
 */
export async function memoryContextFor(prompt: string, env = process.env): Promise<string | undefined> {
  try {
    const relevant = await searchMemories(prompt, 5, env);
    if (relevant.length === 0) return undefined;
    const lines = relevant.map((r) => `- [${r.category}] ${r.content.slice(0, 240)}`);
    return ("Relevant things you remember about this user (use naturally, do not recite):\n" +
      lines.join("\n")).slice(0, 1500);
  } catch {
    return undefined;
  }
}

/** Framed capture from conversation: explicit remember + clear preferences. */
export async function captureFromPrompt(prompt: string, env = process.env): Promise<MemoryRecord | undefined> {
  const explicit = prompt.match(/(?:retiens que|souviens-toi que|remember that)\s+(.+)/i);
  if (explicit?.[1]) return remember(explicit[1].replace(/[.!?]+$/, ""), "fact", "conversation", env);
  const preference = prompt.match(/(?:je préfère|je prefere|i prefer)\s+(.+)/i);
  if (preference?.[1]) {
    return remember(`Prefers ${preference[1].replace(/[.!?]+$/, "")}`, "preference", "conversation", env);
  }
  return undefined;
}

export async function exportToFile(path: string, env = process.env): Promise<void> {
  await writeFile(path, (await exportMemories(env)) + "\n", { mode: 0o600 });
}

export async function importFromFile(path: string, env = process.env): Promise<number> {
  return importMemories(await readFile(path, "utf8"), env);
}
