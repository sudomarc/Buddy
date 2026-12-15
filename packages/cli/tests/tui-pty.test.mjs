import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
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
    provider: 'custom',
    providers: { custom: { baseUrl: provider.baseUrl, label: 'Test provider' } },
  }, null, 2)}\n`, 'utf8');

  const keys = [
    '/models\r',
    '\u001b[B',           // arrow down
    '\r',                // choose model-b
    '/connect\r',
    '\r',                // choose the current provider
    'sk-secret-value\r', // type the key
    '\r',                // confirm the model after connecting
    'Hello there\r',
    '/quit\r',
  ];

  const child = spawn('script', ['-qec', `BUDDY_CONFIG_DIR=${directory} node ${cli}`, '/dev/null'], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk.toString(); });
  child.stderr.on('data', (chunk) => { output += chunk.toString(); });

  const exited = new Promise((resolve) => child.on('close', resolve));
  // The keys are paced so that the interface has switched to raw mode and
  // finished each step before the next one arrives.
  for (const key of keys) {
    child.stdin.write(key);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  child.stdin.end();

  const timer = setTimeout(() => { child.kill('SIGKILL'); }, 20000);
  const code = await exited;
  clearTimeout(timer);

  try {
    assert.equal(code, 0, `the interface did not exit cleanly:\n${output}`);
    const plain = output.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');

    assert.match(plain, /Selected: model-b/);
    assert.match(plain, /Model set to model-b/);
    assert.match(plain, /Selected: Test provider/);
    assert.match(plain, /Saved credential for Test provider/);
    assert.match(plain, /Hello there\./);
    assert.match(plain, /custom\/model-b · 1 step/);
    assert.equal(output.includes('sk-secret-value'), false, 'the key must never be echoed');

    const config = JSON.parse(await readFile(join(directory, 'config.json'), 'utf8'));
    assert.equal(config.model, 'model-b');
    const auth = JSON.parse(await readFile(join(directory, 'auth.json'), 'utf8'));
    assert.equal(auth.accounts.custom.key, 'sk-secret-value');
    assert.equal((await stat(join(directory, 'auth.json'))).mode & 0o777, 0o600);
  } finally {
    await provider.close();
  }
});
