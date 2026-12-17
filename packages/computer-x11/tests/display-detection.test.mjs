import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { resolveDisplay } from '../dist/display-detection.js';
import { CommandError } from '../dist/command.js';
import { X11AuthorizationError } from '../dist/errors.js';

function result(stdout = '', stderr = '', exitCode = 0) {
  return { stdout, stderr, exitCode, signal: null };
}

class FakeRunner {
  constructor(handlers = {}) {
    this.calls = [];
    this.handlers = handlers;
  }

  async run(command, args, options = {}) {
    this.calls.push({ command, args: [...args], options });
    const key = command + ' ' + args.join(' ');
    if (key in this.handlers) {
      const handler = this.handlers[key];
      if (handler instanceof Error) throw handler;
      return handler(command, args, options);
    }
    if (command === 'xdotool') return result('');
    throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
  }
}

function makeSocketDir(numbers) {
  const dir = mkdtempSync(join(tmpdir(), 'buddy-x11-sockets-'));
  for (const number of numbers) {
    writeFileSync(join(dir, `X${number}`), '');
  }
  return dir;
}

test('explicit display option is used without scanning any socket', async () => {
  const runner = new FakeRunner();
  const resolution = await resolveDisplay({ env: {}, runner, display: ':9' });
  assert.deepEqual(resolution, { display: ':9' });
  assert.equal(runner.calls.length, 0);
});

test('env DISPLAY is used without scanning any socket', async () => {
  const runner = new FakeRunner();
  const resolution = await resolveDisplay({ env: { DISPLAY: ':1' }, runner });
  assert.deepEqual(resolution, { display: ':1' });
  assert.equal(runner.calls.length, 0);
});

test('an invalid DISPLAY is still used as-is (probe will fail clearly later)', async () => {
  const runner = new FakeRunner();
  const resolution = await resolveDisplay({ env: { DISPLAY: ':99' }, runner });
  assert.deepEqual(resolution, { display: ':99' });
  assert.equal(runner.calls.length, 0);
});

test('scan finds the first usable socket and injects DISPLAY into the tested environment', async () => {
  const dir = makeSocketDir([0, 1]);
  let lastSeenEnv;
  const runner = new FakeRunner({
    'xdotool getmouselocation': async (_command, _args, options) => {
      lastSeenEnv = options.env;
      if (options.env.DISPLAY === ':0') throw new Error('no server on :0');
      return result('MOUSE 100 200\n');
    },
  });
  const resolution = await resolveDisplay({ env: { USER: 'marco' }, runner, x11UnixDir: dir });
  assert.deepEqual(resolution, { display: ':1' });
  assert.equal(lastSeenEnv.DISPLAY, ':1');
  rmSync(dir, { recursive: true, force: true });
});

test('multiple sockets: first usable one wins', async () => {
  const dir = makeSocketDir([0, 1, 2]);
  const attempts = [];
  const runner = new FakeRunner({
    'xdotool getmouselocation': async (_command, _args, options) => {
      attempts.push(options.env.DISPLAY);
      if (options.env.DISPLAY === ':2') return result('MOUSE 100 200\n');
      throw new CommandError('xdotool', 1, false, false, 'XOpenDisplay failed', "Command 'xdotool' exited with code 1.");
    },
  });
  const resolution = await resolveDisplay({ env: {}, runner, x11UnixDir: dir });
  assert.deepEqual(resolution, { display: ':2' });
  assert.deepEqual(attempts, [':0', ':1', ':2']);
  rmSync(dir, { recursive: true, force: true });
});

test('authorization failure is reported and xhost is never executed by the library', async () => {
  const dir = makeSocketDir([0]);
  const runner = new FakeRunner({
    'xdotool getmouselocation': () => {
      throw new CommandError(
        'xdotool',
        1,
        false,
        false,
        'X11 connection rejected because of wrong authentication.',
        "Command 'xdotool' exited with code 1.",
      );
    },
  });
  const resolution = await resolveDisplay({ env: { USER: 'marco' }, runner, x11UnixDir: dir });
  assert.equal(resolution.display, null);
  assert.ok(resolution.authorization);
  assert.equal(resolution.authorization.display, ':0');
  assert.equal(resolution.authorization.suggestedCommand, 'xhost +si:localuser:marco');
  assert.ok(!runner.calls.some((call) => call.command === 'xhost'));
  // The error is also exposed as X11AuthorizationError by the controller.
  const error = new X11AuthorizationError(resolution.authorization.display, resolution.authorization.suggestedCommand);
  assert.ok(error instanceof X11AuthorizationError);
  assert.match(error.message, /xhost \+si:localuser:marco/);
  rmSync(dir, { recursive: true, force: true });
});

test('no usable display returns null', async () => {
  const dir = makeSocketDir([0]);
  const runner = new FakeRunner({
    'xdotool getmouselocation': () => { throw new Error('no server'); },
  });
  const resolution = await resolveDisplay({ env: {}, runner, x11UnixDir: dir });
  assert.deepEqual(resolution, { display: null });
  assert.equal(resolution.authorization, undefined);
  rmSync(dir, { recursive: true, force: true });
});

test('missing X11 unix directory returns null without running anything', async () => {
  const runner = new FakeRunner();
  const resolution = await resolveDisplay({ env: {}, runner, x11UnixDir: '/tmp/does-not-exist-x11-buddy' });
  assert.deepEqual(resolution, { display: null });
  assert.equal(runner.calls.length, 0);
});
