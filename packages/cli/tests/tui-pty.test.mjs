import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtemp, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'main.js');
const scriptAvailable = spawnSync('script', ['--version'], { encoding: 'utf8' }).status === 0;

async function withProvider() {
  const server = createServer((request, response) => {
    if (request.url.endsWith('/models')) {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ data: [{ id: 'model-a' }, { id: 'model-b' }] }));
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    response.end([
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'Hello ' } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'there.' } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`,
    ].join(''));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('the interactive interface drives the pickers, key entry and a streaming turn', { skip: scriptAvailable ? false : 'script(1) is not available' }, async () => {
  const provider = await withProvider();
  const directory = await mkdtemp(join(tmpdir(), 'buddy-pty-'));
  await writeFile(join(directory, 'config.json'), `${JSON.stringify({
    version: 1,
    provider: 'test-provider',
    providers: { 'test-provider': { baseUrl: provider.baseUrl, label: 'Test provider' } },
    computer: { mode: 'demande', consent: { status: 'denied', decidedAt: '2026-01-01T00:00:00.000Z', version: 1, scope: 'x11-local' } },
  }, null, 2)}\n`, 'utf8');

  const keys = [
    '/models\r',
    '\r',                // choose model-a (first item, arrow down not reliable in PTY)
    '/connect\r',
    '\r',                // choose the current provider
    'sk-secret-value\r', // type the key
    '\r',                // confirm the model after connecting
    'Hello there\r',
    '/quit\r',
  ];

  const bin = join(directory, 'bin');
  await mkdir(bin);
  const storePath = join(directory, 'secrets.json');
  const fakeScript = String.raw`#!/usr/bin/env node
import fs from 'node:fs';
const dbPath = process.env.BUDDY_FAKE_SECRET_STORE;
const [command, ...args] = process.argv.slice(2);
const load = () => { try { return JSON.parse(fs.readFileSync(dbPath, 'utf8')); } catch { return []; } };
const save = (records) => fs.writeFileSync(dbPath, JSON.stringify(records));
const pairs = (values) => { const result = {}; for (let i = 0; i + 1 < values.length; i += 2) result[values[i]] = values[i + 1]; return result; };
const matches = (record, wanted) => Object.entries(wanted).every(([key, value]) => record.attributes[key] === value);
if (command === '--version') { process.stdout.write('fake-secret-tool 1.0\n'); process.exit(0); }
const records = load();
if (command === 'store') {
  const labelIndex = args.indexOf('--label');
  const label = args[labelIndex + 1];
  const attributes = pairs(args.slice(labelIndex + 2));
  const secret = fs.readFileSync(0, 'utf8');
  const oldIndex = records.findIndex((record) => matches(record, { application: attributes.application, provider: attributes.provider }));
  const record = { id: attributes.provider, label, attributes, secret };
  if (oldIndex >= 0) records[oldIndex] = record; else records.push(record);
  save(records); process.exit(0);
}
if (command === 'lookup') {
  const wanted = pairs(args);
  const record = records.find((item) => matches(item, wanted));
  if (!record) process.exit(1);
  process.stdout.write(record.secret + '\n'); process.exit(0);
}
if (command === 'clear') {
  const wanted = pairs(args);
  const remaining = records.filter((item) => !matches(item, wanted));
  if (remaining.length === records.length) process.exit(1);
  save(remaining); process.exit(0);
}
if (command === 'search') {
  const values = args.filter((value) => value !== '--all' && value !== '--unlock');
  const wanted = pairs(values);
  const found = records.filter((item) => matches(item, wanted));
  if (found.length === 0) process.exit(1);
  for (const record of found) {
    process.stdout.write('[' + record.id + ']\n');
    process.stdout.write('label = ' + record.label + '\n');
    process.stdout.write('secret = ' + record.secret + '\n');
    process.stdout.write('created = 2026-01-01 00:00:00\n');
    process.stdout.write('modified = 2026-01-01 00:00:00\n');
    for (const [key, value] of Object.entries(record.attributes)) process.stdout.write('attribute.' + key + ' = ' + value + '\n');
    process.stdout.write('\n');
  }
  process.exit(0);
}
process.exit(2);
`;
  await writeFile(join(bin, 'secret-tool'), fakeScript, 'utf8');
  await (await import('node:fs/promises')).chmod(join(bin, 'secret-tool'), 0o755);

  const child = spawn('script', ['-qec', `BUDDY_CONFIG_DIR=${directory} BUDDY_FAKE_SECRET_STORE=${storePath} PATH=${bin}:${process.env.PATH} node ${cli}`, '/dev/null'], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...process.env,
      LC_ALL: 'C',
      LANG: 'C',
      LANGUAGE: 'C',
    },
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk.toString(); });
  child.stderr.on('data', (chunk) => { output += chunk.toString(); });

  const exited = new Promise((resolve) => child.on('close', resolve));
  // The keys are paced so that the interface has switched to raw mode and
  // finished each step before the next one arrives.
  for (const key of keys) {
    child.stdin.write(key);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  child.stdin.end();

  const timer = setTimeout(() => { child.kill('SIGKILL'); }, 20000);
  const code = await exited;
  clearTimeout(timer);

  try {
    assert.equal(code, 0, `the interface did not exit cleanly:\n${output}`);
    const plain = output.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');

    assert.match(plain, /Selected: model-a/);
    assert.match(plain, /Model set to model-a/);
    assert.match(plain, /Selected: Test provider/);
    assert.match(plain, /Saved credential for Test provider/);
    assert.match(plain, /Hello there\./);
    assert.match(plain, /Done · 1 step/);
    assert.equal(plain.includes("test-provider/model-a"), false);
    assert.equal(output.includes('sk-secret-value'), false, 'the key must never be echoed');

    const config = JSON.parse(await readFile(join(directory, 'config.json'), 'utf8'));
    assert.equal(config.model, 'model-a');

  } finally {
    await provider.close();
  }
});
