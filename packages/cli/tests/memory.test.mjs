import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  captureFromPrompt, correctMemory, exportMemories, forgetMemory,
  importMemories, listMemories, memoryContextFor, remember, searchMemories,
} from "../dist/memory.js";

async function env() {
  const dir = await mkdtemp(join(tmpdir(), "buddy-memory-"));
  return { ...process.env, BUDDY_CONFIG_DIR: join(dir, "config"), HOME: dir };
}

test("remember, relevance search, correct, forget, export/import", async () => {
  const e = await env();
  const a = await remember("Lives in Conakry and studies computer science", "fact", "cli", e);
  await remember("Prefers short answers in French", "preference", "cli", e);
  await remember("Building Buddy, a Jarvis-like personal agent", "project", "cli", e);
  await remember("Goal: cybersecurity internship", "goal", "cli", e);
  await remember("Lucien is the UNIVIA co-builder", "person", "person:Lucien", e);
  assert.equal((await listMemories(undefined, e)).length, 5);
  // accent-insensitive, relevance-ranked
  const hits = await searchMemories("études informatique conakry", 5, e);
  assert.ok(hits.length >= 1);
  const corrected = await correctMemory(a.id, "Lives in Conakry, first-year computer science student", e);
  assert.match(corrected.content, /first-year/);
  assert.equal((await searchMemories("studies computer", 5, e)).some((r) => r.content.includes("studies")), false);
  const exported = await exportMemories(e);
  assert.match(exported, /buddy-memory/);
  const e2 = await env();
  assert.equal(await importMemories(exported, e2), 5);
  assert.equal((await listMemories(undefined, e2)).length, 5);
  await forgetMemory("cybersecurity internship", e);
  assert.equal((await searchMemories("cybersecurity", 5, e)).length, 0);
  // encrypted at rest: plaintext fact must not appear in the data file
  const raw = await readFile(join(e.BUDDY_CONFIG_DIR, "memory.enc.json"), "utf8");
  assert.equal(raw.includes("Conakry"), false);
});

test("framed capture and discretion-capped context", async () => {
  const e = await env();
  const captured = await captureFromPrompt("Retiens que je me lève à 6h pour l'université", e);
  assert.ok(captured);
  assert.match(captured.content, /6h/);
  const pref = await captureFromPrompt("Je préfère les réponses courtes", e);
  assert.equal(pref.category, "preference");
  const ctx = await memoryContextFor("à quelle heure je me lève pour l'université ?", e);
  assert.match(ctx, /6h/);
  assert.equal(await memoryContextFor("quantum chromodynamics lattice", e), undefined);
});
