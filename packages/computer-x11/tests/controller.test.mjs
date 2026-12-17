import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CommandError,
  CommandNotFoundError,
  HeadlessActivityIndicator,
  SpawnCommandRunner,
  X11BoundsError,
  X11CaptureError,
  X11ComputerController,
  X11EmergencyStopError,
  X11UnavailableError,
  X11WindowNotFoundError,
  applicationName,
  parseActiveWindowId,
  parseDisplayGeometry,
  parseWindowId,
  parseWindowList,
  readPngDimensions,
} from '../dist/index.js';

const context = { userId: 'alice' };

function result(stdout = '', stderr = '', exitCode = 0) {
  return { stdout, stderr, exitCode, signal: null };
}

function pngHeader(width, height) {
  const buffer = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0);
  buffer.writeUInt32BE(13, 8);
  buffer.write('IHDR', 12, 'ascii');
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

class FakeRunner {
  constructor() {
    this.calls = [];
    this.handlers = [];
    this.display = { width: 1366, height: 768 };
    this.windows = [
      { id: '0x04e00017', desktop: 0, pid: 1234, x: 0, y: 0, width: 800, height: 600, className: 'xev.Xev', title: 'Buddy Test' },
      { id: '0x04800003', desktop: 0, pid: 4321, x: 10, y: 10, width: 500, height: 400, className: 'Navigator.firefox', title: 'Browser' },
    ];
    this.active = 0x04800003;
  }

  on(predicate, handler) {
    this.handlers.push({ predicate, handler });
    return this;
  }

  windowOutput() {
    return this.windows.map((window) => (
      `${window.id} ${window.desktop} ${window.pid} ${window.x} ${window.y} ${window.width} ${window.height} ${window.className} host ${window.title}\n`
    )).join('');
  }

  async run(command, args, options = {}) {
    this.calls.push({ command, args: [...args], options });
    for (const entry of this.handlers) {
      if (entry.predicate(command, args)) {
        const value = await entry.handler(command, args, options);
        if (value !== undefined) return value;
      }
    }

    if (command === 'xdotool' && args[0] === 'getdisplaygeometry') {
      return result(`${this.display.width} ${this.display.height}\n`);
    }
    if (command === 'xdotool' && args[0] === 'getactivewindow') {
      return result(`${this.active}\n`);
    }
    if (command === 'xdotool') return result('');
    if (command === 'wmctrl' && args[0] === '--version') return result('1.07\n');
    if (command === 'wmctrl' && args[0] === '-l') return result(this.windowOutput());
    if (command === 'wmctrl' && args[0] === '-i' && args[1] === '-a') {
      this.active = Number.parseInt(args[2], 16);
      return result('');
    }
    if (command === 'scrot' && args[0] === '--help') return result('usage\n');
    if (command === 'scrot') {
      const file = args[args.indexOf('--file') + 1];
      const regionIndex = args.indexOf('-a');
      let width = this.display.width;
      let height = this.display.height;
      if (regionIndex !== -1) {
        const values = args[regionIndex + 1].split(',').map(Number);
        width = values[2];
        height = values[3];
      }
      await fs.writeFile(file, pngHeader(width, height));
      return result('');
    }
    if (command === 'xdpyinfo') return result('    XTEST\n');
    throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
  }
}

async function createController(runner = new FakeRunner(), options = {}) {
  return X11ComputerController.create({
    runner,
    env: { DISPLAY: ':0', XDG_SESSION_TYPE: 'x11' },
    indicator: new HeadlessActivityIndicator(),
    idleIndicatorTimeoutMs: 0,
    ...options,
  });
}

test('parsers reject malformed native output', () => {
  assert.deepEqual(parseDisplayGeometry('1366 768\n'), { width: 1366, height: 768 });
  assert.deepEqual(parseDisplayGeometry('1920x1080'), { width: 1920, height: 1080 });
  assert.throws(() => parseDisplayGeometry('desktop'), X11UnavailableError);
  assert.equal(parseWindowId('0x04e00017'), 0x04e00017);
  assert.throws(() => parseWindowId('81788951'), TypeError);
  assert.equal(parseActiveWindowId('81788951\n'), 81788951);
  assert.equal(parseActiveWindowId('0\n'), undefined);
  assert.equal(applicationName('Navigator.firefox'), 'firefox');
  assert.equal(applicationName('N/A'), 'unknown');
  assert.equal(parseWindowList('0x04e00017 0 1234 0 0 800 600 xev.Xev host Buddy Test\n')[0].title, 'Buddy Test');
  assert.throws(() => parseWindowList('nonsense\n'), /unrecognized/);
  assert.deepEqual(readPngDimensions(pngHeader(320, 200)), { width: 320, height: 200 });
  assert.throws(() => readPngDimensions(Buffer.from('not a png')), X11CaptureError);
});

test('controller creation fails clearly without a usable X11 environment', async () => {
  const noDisplayRunner = new FakeRunner();
  noDisplayRunner.on(
    (command, args) => command === 'xdotool' && args[0] === 'getmouselocation',
    () => { throw new Error('no display available'); },
  );
  await assert.rejects(
    X11ComputerController.create({
      runner: noDisplayRunner,
      env: {},
      indicator: new HeadlessActivityIndicator(),
    }),
    X11UnavailableError,
  );
  await assert.rejects(
    X11ComputerController.create({
      runner: new FakeRunner(),
      env: { DISPLAY: ':0', XDG_SESSION_TYPE: 'wayland' },
      indicator: new HeadlessActivityIndicator(),
    }),
    /X11 sessions/,
  );

  const missingRunner = new FakeRunner();
  missingRunner.on((command) => command === 'xdotool', () => {
    throw new CommandNotFoundError('xdotool');
  });
  await assert.rejects(createController(missingRunner), X11UnavailableError);
});

test('pointer, click, drag, scroll and keyboard actions dispatch real X11 commands', async () => {
  const runner = new FakeRunner();
  const controller = await createController(runner);

  await controller.movePointer({ x: 120, y: 240 }, context);
  let call = runner.calls.at(-1);
  assert.equal(call.command, 'xdotool');
  assert.deepEqual(call.args.slice(0, 3), ['mousemove', '120', '240']);

  await controller.clickPointer('right', 2, context);
  call = runner.calls.at(-1);
  assert.deepEqual(call.args, ['click', '--delay', '120', '--repeat', '2', '3']);

  await controller.dragPointer({ x: 10, y: 10 }, { x: 50, y: 60 }, 'left', context);
  call = runner.calls.at(-1);
  assert.deepEqual(call.args, [
    'mousemove', '10', '10', 'sleep', '0.03',
    'mousedown', '1',
    'mousemove', '50', '60', 'sleep', '0.05',
    'mouseup', '1',
  ]);

  await controller.scrollPointer(0, 1, context);
  call = runner.calls.at(-1);
  assert.deepEqual(call.args, ['click', '--delay', '12', '--repeat', '1', '5']);

  await controller.scrollPointer(-240, 0, context);
  call = runner.calls.at(-1);
  assert.deepEqual(call.args, ['click', '--delay', '12', '--repeat', '2', '6']);

  await controller.typeText('buddy123', context);
  call = runner.calls.at(-1);
  assert.deepEqual(call.args, ['type', '--clearmodifiers', '--delay', '5', '--file', '-']);
  assert.equal(call.options.input, 'buddy123');
  assert.equal(call.args.includes('buddy123'), false);

  await controller.pressKeys(['CTRL', 'L'], context);
  call = runner.calls.at(-1);
  assert.deepEqual(call.args, ['key', '--clearmodifiers', '--delay', '12', 'ctrl+l']);

  await controller.pressKeys(['ARROWUP'], context);
  assert.equal(runner.calls.at(-1).args.at(-1), 'Up');
  await controller.pressKeys(['F12'], context);
  assert.equal(runner.calls.at(-1).args.at(-1), 'F12');
});

test('invalid native arguments are rejected before dispatch', async () => {
  const runner = new FakeRunner();
  const controller = await createController(runner);
  const before = runner.calls.length;

  await assert.rejects(controller.movePointer({ x: -1, y: 0 }, context), RangeError);
  await assert.rejects(controller.movePointer({ x: 1366, y: 0 }, context), X11BoundsError);
  await assert.rejects(controller.captureScreen({ x: 0, y: 0, width: 20_000, height: 10 }, context), RangeError);
  await assert.rejects(controller.scrollPointer(0, 0, context), /non-zero/);
  await assert.rejects(controller.typeText('', context), TypeError);
  await assert.rejects(controller.typeText('a\u0000b', context), TypeError);
  await assert.rejects(controller.pressKeys(['CTRL', 'CTRL'], context), /duplicate/);
  await assert.rejects(controller.pressKeys(['LAUNCH_SHELL'], context), /Unsupported/);
  await assert.rejects(controller.pressKeys(['CTRL', 'L', 'SHIFT', 'TAB', 'ALT'], context), TypeError);
  await assert.rejects(controller.focusWindow('not-a-window', context), TypeError);

  assert.equal(runner.calls.length, before + 1);
  for (const call of runner.calls.slice(before)) {
    assert.equal(call.command, 'xdotool');
    assert.equal(call.args[0], 'getdisplaygeometry');
  }
});

test('drag releases the mouse button when a native action fails', async () => {
  const runner = new FakeRunner();
  runner.on(
    (command, args) => command === 'xdotool' && args[0] === 'mousemove' && args.includes('mousedown'),
    () => { throw new Error('simulated drag failure'); },
  );
  const controller = await createController(runner);

  await assert.rejects(
    controller.dragPointer({ x: 10, y: 10 }, { x: 50, y: 60 }, 'left', context),
    /simulated drag failure/,
  );
  assert.ok(runner.calls.some((call) => (
    call.command === 'xdotool'
    && call.args[0] === 'mouseup'
    && call.args[1] === '1'
  )));
});

test('screen captures are real PNG-sized results and bounds are enforced', async () => {
  const runner = new FakeRunner();
  const tempDirectory = join(tmpdir(), `buddy-x11-unit-${process.pid}-${Date.now()}`);
  const controller = await createController(runner, { tempDirectory });

  const full = await controller.captureScreen(undefined, context);
  assert.equal(full.mimeType, 'image/png');
  assert.equal(full.width, 1366);
  assert.equal(full.height, 768);
  assert.ok(full.base64.length > 0);
  assert.match(full.id, /^x11-/);

  const region = await controller.captureScreen({ x: 10, y: 20, width: 100, height: 50 }, context);
  assert.equal(region.width, 100);
  assert.equal(region.height, 50);

  await assert.rejects(
    controller.captureScreen({ x: 1360, y: 0, width: 20, height: 10 }, context),
    X11BoundsError,
  );
  assert.deepEqual(await fs.readdir(tempDirectory), []);

  const badRunner = new FakeRunner();
  badRunner.on(
    (command, args) => command === 'scrot' && args[0] !== '--help',
    async (command, args) => {
      const file = args[args.indexOf('--file') + 1];
      await fs.writeFile(file, 'not a png');
      return result('');
    },
  );
  const badController = await createController(badRunner);
  await assert.rejects(badController.captureScreen(undefined, context), X11CaptureError);
});

test('window listing and focus validation use live window metadata', async () => {
  const runner = new FakeRunner();
  const controller = await createController(runner);

  const windows = await controller.listWindows(context);
  assert.equal(windows.length, 2);
  assert.deepEqual(windows[0], {
    id: '0x04e00017',
    title: 'Buddy Test',
    application: 'Xev',
    focused: false,
  });
  assert.equal(windows[1].application, 'firefox');
  assert.equal(windows[1].focused, true);

  await controller.focusWindow('0x04e00017', context);
  assert.equal(runner.active, 0x04e00017);
  assert.ok(runner.calls.some((call) => (
    call.command === 'wmctrl' && call.args[0] === '-i' && call.args[1] === '-a'
  )));

  await assert.rejects(controller.focusWindow('0x09999999', context), X11WindowNotFoundError);
});

test('emergency stop aborts in-flight work and latches until reset', async () => {
  const runner = new FakeRunner();
  runner.on(
    (command, args) => command === 'xdotool' && args[0] === 'type',
    (_command, _args, options) => new Promise((_resolve, reject) => {
      if (options.signal.aborted) {
        reject(options.signal.reason);
        return;
      }
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    }),
  );
  const controller = await createController(runner);

  const pending = controller.typeText('a long stream of text', context);
  await new Promise((resolve) => setImmediate(resolve));
  controller.stop('test stop');

  await assert.rejects(pending, X11EmergencyStopError);
  assert.equal(controller.isStopped, true);
  await assert.rejects(controller.movePointer({ x: 1, y: 1 }, context), X11EmergencyStopError);

  controller.reset();
  await controller.movePointer({ x: 1, y: 1 }, context);
  assert.equal(controller.isStopped, false);

  await controller.dispose();
});

test('visible indicator is shown, can stop control, and hides after idle', async () => {
  const runner = new FakeRunner();
  const indicator = {
    name: 'fake',
    shows: 0,
    hides: 0,
    callback: null,
    async show(callback) {
      this.shows += 1;
      this.callback = callback;
    },
    async hide() {
      this.hides += 1;
    },
  };
  const controller = await createController(runner, { indicator, idleIndicatorTimeoutMs: 25 });

  await controller.movePointer({ x: 1, y: 1 }, context);
  assert.equal(indicator.shows, 1);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(indicator.hides, 1);

  indicator.callback();
  assert.equal(controller.isStopped, true);
  await assert.rejects(controller.movePointer({ x: 1, y: 1 }, context), X11EmergencyStopError);

  controller.reset();
  await controller.movePointer({ x: 2, y: 2 }, context);
  assert.equal(indicator.shows, 2);
  await controller.dispose();
});

test('spawn command runner bounds output, honors input, timeout and abort', async () => {
  const runner = new SpawnCommandRunner();
  const echoed = await runner.run(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], {
    input: 'hello',
    timeoutMs: 5_000,
  });
  assert.equal(echoed.stdout, 'hello');

  await assert.rejects(
    runner.run(process.execPath, ['-e', 'process.exit(3)'], { timeoutMs: 5_000 }),
    (error) => error instanceof CommandError && error.exitCode === 3,
  );
  await assert.rejects(
    runner.run(process.execPath, ['-e', 'setTimeout(() => undefined, 10000)'], { timeoutMs: 50 }),
    (error) => error instanceof CommandError && error.timedOut,
  );
  await assert.rejects(
    runner.run(process.execPath, ['-e', 'process.stdout.write("x".repeat(10000))'], {
      timeoutMs: 5_000,
      maxOutputBytes: 100,
    }),
    (error) => error instanceof CommandError && /output limit/.test(error.message),
  );
  await assert.rejects(
    runner.run('buddy-command-that-does-not-exist', []),
    CommandNotFoundError,
  );

  const abort = new AbortController();
  const pending = runner.run(process.execPath, ['-e', 'setTimeout(() => undefined, 10000)'], {
    timeoutMs: 10_000,
    signal: abort.signal,
  });
  abort.abort(new Error('test abort'));
  await assert.rejects(pending, /test abort/);
});
