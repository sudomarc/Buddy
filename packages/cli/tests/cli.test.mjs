import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'main.js');

/** Each run gets its own data dir so tests never touch the developer's ~/.buddy. */
function isolatedDataEnv() {
  return { BUDDY_DATA_DIR: mkdtempSync(join(tmpdir(), 'buddy-cli-test-')) };
}

function runCli(args, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

async function withProvider(handler) {
  const requests = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk.toString(); });
    request.on('end', () => {
      const record = {
        method: request.method,
        url: request.url,
        authorization: request.headers.authorization,
        body: body ? JSON.parse(body) : undefined,
      };
      requests.push(record);
      const result = handler(record);
      response.writeHead(result.status ?? 200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(result.body));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}/v1`;
  return {
    baseUrl,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('help and version are available without configuration', async () => {
  const help = await runCli(['help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /Usage:/);
  assert.match(help.stdout, /run\s+Send a prompt/);

  const version = await runCli(['--version']);
  assert.equal(version.code, 0);
  assert.match(version.stdout, /^buddy \d+\.\d+\.\d+/);

  const commandHelp = await runCli(['run', '--help']);
  assert.equal(commandHelp.code, 0);
  assert.match(commandHelp.stdout, /--base-url/);
});

test('usage errors are rejected with exit code 2', async () => {
  const unknown = await runCli(['frobnicate']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.stderr, /Unknown command/);

  const missing = await runCli(['run', '--base-url', 'https://example.com/v1', '--model', 'm']);
  assert.equal(missing.code, 2);
  assert.match(missing.stderr, /requires a prompt/);

  const unknownFlag = await runCli(['doctor', '--nope']);
  assert.equal(unknownFlag.code, 2);
  assert.match(unknownFlag.stderr, /Unknown option/);

  const badEnv = await runCli([
    'run', '--base-url', 'https://example.com/v1', '--model', 'm',
    '--api-key-env', 'NOT VALID', 'hi',
  ]);
  assert.equal(badEnv.code, 2);
  assert.match(badEnv.stderr, /not a valid environment variable/);
});

test('demo runs a real offline agent/tool loop', async () => {
  const result = await runCli(['demo']);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /deterministic; no network/);
  assert.match(result.stdout, /get_time tool returned/);
  assert.match(result.stdout, /2 agent step/);
  assert.match(result.stdout, /safety screening/);
  assert.match(result.stdout, /Degraded retry completed without the image/);
});

test('doctor reports runtime and desktop checks without leaking secrets', async () => {
  const result = await runCli(['doctor', '--json'], { BUDDY_API_KEY: 'super-secret-value' });
  assert.equal(result.code, 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.ok, true);
  assert.ok(report.checks.some((check) => check.name === 'node' && check.status === 'ok'));
  assert.ok(report.checks.some((check) => check.name === 'credentials' && check.status === 'ok'));
  assert.equal(result.stdout.includes('super-secret-value'), false);
  assert.equal(result.stderr.includes('super-secret-value'), false);
});

test('models lists provider models and forwards the key only as a header', async () => {
  const provider = await withProvider(() => ({
    body: { data: [{ id: 'model-a', owned_by: 'test' }, { id: 'model-b', owned_by: 'test' }] },
  }));
  try {
    const result = await runCli(
      ['models', '--base-url', provider.baseUrl, '--api-key-env', 'BUDDY_API_KEY', '--json'],
      { BUDDY_API_KEY: 'test-key-value' },
    );
    assert.equal(result.code, 0);
    const models = JSON.parse(result.stdout);
    assert.deepEqual(models.map((model) => model.id), ['model-a', 'model-b']);
    assert.equal(provider.requests.length, 1);
    assert.equal(provider.requests[0].authorization, 'Bearer test-key-value');
    assert.equal(result.stdout.includes('test-key-value'), false);
    assert.equal(result.stderr.includes('test-key-value'), false);
  } finally {
    await provider.close();
  }
});

test('run completes an OpenAI-compatible tool-calling loop', async () => {
  const provider = await withProvider((record) => {
    const hasToolResult = record.body.messages.some((message) => message.role === 'tool');
    assert.ok(Array.isArray(record.body.tools));
    assert.equal(record.body.tools[0].function.name, 'get_time');
    if (!hasToolResult) {
      return {
        body: {
          choices: [{
            finish_reason: 'tool_calls',
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [{ id: 'call_1', function: { name: 'get_time', arguments: '{}' } }],
            },
          }],
        },
      };
    }
    return {
      body: {
        choices: [{
          finish_reason: 'stop',
          message: { role: 'assistant', content: 'The tool returned the current time.' },
        }],
      },
    };
  });
  try {
    const result = await runCli([
      'run',
      '--base-url', provider.baseUrl,
      '--model', 'test-model',
      '--system', 'Be concise.',
      'What time is it?',
    ], isolatedDataEnv());
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /The tool returned the current time\./);
    assert.equal(provider.requests.length, 2);
    assert.ok(provider.requests[0].body.messages.some((message) => message.role === 'system'));
  } finally {
    await provider.close();
  }
});

test('run surfaces provider failures without a stack trace by default', async () => {
  const provider = await withProvider(() => ({
    status: 401,
    body: { error: { message: 'invalid api key' } },
  }));
  try {
    const result = await runCli([
      'run', '--base-url', provider.baseUrl, '--model', 'test-model', 'hello',
    ], isolatedDataEnv());
    assert.equal(result.code, 1);
    assert.match(result.stderr, /invalid api key/);
    assert.equal(result.stderr.includes('    at '), false);
  } finally {
    await provider.close();
  }
});

test('local-ai help and status do not require a model download', async () => {
  const help = await runCli(['local-ai', '--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /buddy local-ai setup/);
  assert.match(help.stdout, /SHA-256 verified/);

  const status = await runCli(['local-ai', 'status'], {
    BUDDY_DATA_DIR: join(tmpdir(), 'buddy-local-ai-status-test'),
  });
  assert.equal(status.code, 0, status.stderr);
  assert.match(status.stdout, /Supported:/);
  assert.match(status.stdout, /Installed: false/);
});

test('analyze is a wired read-only command', async () => {
  const help = await runCli(['analyze', '--help']);
  assert.equal(help.code, 0, help.stderr);
  assert.match(help.stdout, /buddy analyze/);
  assert.match(help.stdout, /read-only/);

  const general = await runCli(['--help']);
  assert.match(general.stdout, /analyze\s+Read-only report/);

  const bad = await runCli(['analyze', 'extra']);
  assert.equal(bad.code, 2);
});
