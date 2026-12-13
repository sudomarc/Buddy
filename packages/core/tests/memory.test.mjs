import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryMemoryStore } from '../dist/index.js';

test('memory records are isolated by user and can be edited/deleted', async () => {
  let tick = 0;
  const store = new InMemoryMemoryStore(() => new Date(1_700_000_000_000 + tick++ * 1000));
  await store.create({ id: 'm1', userId: 'alice', category: 'preference', content: '  Prefers concise answers  ' });
  assert.equal((await store.get('bob', 'm1')), undefined);
  assert.equal((await store.list('bob')).length, 0);
  const updated = await store.update('alice', 'm1', 'Prefers precise technical answers');
  assert.equal(updated.content, 'Prefers precise technical answers');
  assert.ok(updated.updatedAt > updated.createdAt);
  assert.equal((await store.search('alice', 'precise technical')).length, 1);
  assert.equal(await store.delete('bob', 'm1'), false);
  assert.equal(await store.delete('alice', 'm1'), true);
});

test('memory rejects empty content and duplicate IDs per user', async () => {
  const store = new InMemoryMemoryStore();
  await assert.rejects(store.create({ id: 'm1', userId: 'alice', category: 'fact', content: ' ' }), /cannot be empty/);
  await store.create({ id: 'm1', userId: 'alice', category: 'fact', content: 'Valid' });
  await assert.rejects(store.create({ id: 'm1', userId: 'alice', category: 'fact', content: 'Again' }), /already exists/);
  await store.create({ id: 'm1', userId: 'bob', category: 'fact', content: 'Separate user' });
});
