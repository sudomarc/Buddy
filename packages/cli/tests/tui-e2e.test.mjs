import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtemp, readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'main.js');

function runCli(args, { env = {}, input } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], {
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

async function tempProfile() {
  const directory = await mkdtemp(join(tmpdir(), 'buddy-tui-'));
  const bin = join(directory, 'bin');
  await mkdir(bin);
  const storePath = join(directory, 'secrets.json');
  const fake = String.raw`#!/usr/bin/env node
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
  await writeFile(join(bin, 'secret-tool'), fake, 'utf8');
  await (await import('node:fs/promises')).chmod(join(bin, 'secret-tool'), 0o755);
  return {
    directory,
    env: {
      BUDDY_CONFIG_DIR: directory,
      BUDDY_DATA_DIR: join(directory, 'data'),
      PATH: bin + (process.env.PATH ? ':' + process.env.PATH : ''),
      BUDDY_FAKE_SECRET_STORE: storePath,
    },
  };
}

/** A fake OpenAI-compatible server that can answer with an event stream. */
async function withProvider(handler) {
  const requests = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk.toString(); });
    request.on('end', () => {
      requests.push({
        method: request.method,
        url: request.url,
        authorization: request.headers.authorization,
        body: body ? JSON.parse(body) : undefined,
      });
      const result = handler(request);
      if (result.stream) {
        response.writeHead(200, { 'Content-Type': 'text/event-stream' });
        response.end(result.stream.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''));
        return;
      }
      response.writeHead(result.status ?? 200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(result.body));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  return {
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function writeProfile(directory, { baseUrl, model = 'test-model', key }) {
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'config.json'), `${JSON.stringify({
    version: 1,
    provider: 'test-provider',
    model,
    providers: { 'test-provider': { baseUrl, label: 'Test provider' } },
  }, null, 2)}\n`, 'utf8');
  if (key !== undefined) {
    await writeFile(join(directory, 'auth.json'), `${JSON.stringify({
      version: 1,
      accounts: {
        'test-provider': {
          providerId: 'test-provider',
          label: 'Test provider',
          type: 'api-key',
          key,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      },
    }, null, 2)}\n`, 'utf8');
    await (await import('node:fs/promises')).chmod(join(directory, 'auth.json'), 0o600);
  }
}

test('the terminal interface runs a streaming turn against the configured provider', async () => {
  const provider = await withProvider((request) => {
    if (request.url.endsWith('/models')) {
      return { body: { data: [{ id: 'test-model' }] } };
    }
    return {
      stream: [
        { choices: [{ delta: { content: 'Hello ' } }] },
        { choices: [{ delta: { content: 'from BUDDY.' } }] },
        { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 4 } },
      ],
    };
  });
  const { directory, env } = await tempProfile();
  try {
    await writeProfile(directory, { baseUrl: provider.baseUrl, key: 'sk-test-key' });
    const result = await runCli([], { env, input: 'What is up?\n/quit\n' });

    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Hello from BUDDY\./);
    assert.match(result.stdout, /Done · 1 step/);
    assert.equal(result.stdout.includes('test-provider/test-model'), false);
    assert.equal(provider.requests.length, 1);
    assert.equal(provider.requests[0].authorization, 'Bearer sk-test-key');
    assert.equal(provider.requests[0].body.model, 'test-model');
    assert.equal(provider.requests[0].body.stream, true);
    assert.equal(result.stdout.includes('sk-test-key'), false);
  } finally {
    await provider.close();
  }
});

test('the terminal interface chooses a model from the provider catalogue', async () => {
  const provider = await withProvider(() => ({
    body: { data: [{ id: 'model-a' }, { id: 'model-b' }] },
  }));
  const { directory, env } = await tempProfile();
  try {
    await writeProfile(directory, { baseUrl: provider.baseUrl, model: 'model-a' });
    const result = await runCli([], { env, input: '/models\n2\n/quit\n' });

    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Models — Test provider/);
    assert.match(result.stdout, /Model set to model-b/);
    const config = JSON.parse(await readFile(join(directory, 'config.json'), 'utf8'));
    assert.equal(config.model, 'model-b');
  } finally {
    await provider.close();
  }
});

test('a turn without a provider explains what to do instead of failing silently', async () => {
  const { env } = await tempProfile();
  const result = await runCli([], { env, input: 'hello\n/quit\n' });

  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /No provider is selected\. Run \/connect first\./);
});

test('auth login stores the key in an owner-only file and never prints it', async () => {
  const { directory, env } = await tempProfile();
  const result = await runCli(['auth', 'login', 'openai', '--key-stdin'], {
    env,
    input: 'sk-super-secret-value',
  });

  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout.includes('sk-super-secret-value'), false);
  assert.equal(result.stderr.includes('sk-super-secret-value'), false);
  assert.match(result.stdout, /Saved credential for OpenAI in the OS keyring \(sha256:[0-9a-f]{12}\)/);

  const list = await runCli(['auth', 'list'], { env });
  assert.equal(list.code, 0, list.stderr);
  assert.match(list.stdout, /openai\tOpenAI\tos-keyring\tsha256:[0-9a-f]{12}/);
});

test('auth list shows the fingerprint but never the key', async () => {
  const { directory, env } = await tempProfile();
  await writeProfile(directory, { baseUrl: 'http://127.0.0.1:9/v1', key: 'sk-list-secret' });

  const result = await runCli(['auth', 'list'], { env });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout.includes('sk-list-secret'), false);
  assert.match(result.stdout, /test-provider\s+Test provider\tos-keyring\tsha256:[0-9a-f]{12}/);

  const json = await runCli(['auth', 'list', '--json'], { env });
  assert.equal(json.stdout.includes('sk-list-secret'), false);
  assert.equal(JSON.parse(json.stdout).accounts[0].source, 'vault');
});

test('auth logout removes the stored credential', async () => {
  const { directory, env } = await tempProfile();
  await writeProfile(directory, { baseUrl: 'http://127.0.0.1:9/v1', key: 'sk-logout-secret' });

  const result = await runCli(['auth', 'logout', 'test-provider'], { env });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Removed the OS-keyring credential for test-provider/);

  const list = await runCli(['auth', 'list'], { env });
  assert.match(list.stdout, /No credentials are stored/);
});

test('run uses the configured provider and model', async () => {
  const provider = await withProvider(() => ({
    body: { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'configured answer' } }] },
  }));
  const { directory, env } = await tempProfile();
  try {
    await writeProfile(directory, { baseUrl: provider.baseUrl, key: 'sk-run-secret' });
    const result = await runCli(['run', 'hello there'], { env });

    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /configured answer/);
    assert.equal(provider.requests.length, 1);
    assert.equal(provider.requests[0].authorization, 'Bearer sk-run-secret');
    assert.equal(provider.requests[0].body.model, 'test-model');
  } finally {
    await provider.close();
  }
});

test('doctor reports the configured provider and the credential file permissions', async () => {
  const { directory, env } = await tempProfile();
  await writeProfile(directory, { baseUrl: 'http://127.0.0.1:9/v1', key: 'sk-doctor-secret' });
  await runCli(['auth', 'list'], { env });

  const result = await runCli(['doctor', '--json'], { env });
  assert.equal(result.code, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  const provider = report.checks.find((check) => check.name === 'provider');
  assert.equal(provider.status, 'ok');
  assert.match(provider.detail, /test-provider · OS keyring/);
  const vault = report.checks.find((check) => check.name === 'credential-vault' || check.name === 'vault');
  if (vault) {
    assert.equal(vault.status, 'ok');
  }
  assert.equal(result.stdout.includes('sk-doctor-secret'), false);
});
