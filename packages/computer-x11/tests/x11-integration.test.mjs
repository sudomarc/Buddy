import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  HeadlessActivityIndicator,
  X11BoundsError,
  X11ComputerController,
  X11EmergencyStopError,
  X11WindowNotFoundError,
  parseDisplayGeometry,
} from '../dist/index.js';

const enabled = process.env.BUDDY_X11_INTEGRATION === '1'
  && process.platform === 'linux'
  && Boolean(process.env.DISPLAY);
const skip = enabled ? false : 'Set BUDDY_X11_INTEGRATION=1 on a Linux X11 desktop to run native integration tests.';
const context = { userId: 'integration' };

let originalActive = 0;
let originalPointer = { X: 0, Y: 0 };
let xev = null;
let xevOutput = '';
let outputCursor = 0;
let controller = null;
let targetWindow = null;

function run(command, args) {
  return execFileSync(command, args, { encoding: 'utf8', timeout: 5_000 }).trim();
}

function hasCommand(command) {
  return spawnSync('which', [command], { encoding: 'utf8' }).status === 0;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function markOutput() {
  outputCursor = xevOutput.length;
}

function outputSinceMark() {
  return xevOutput.slice(outputCursor);
}

async function waitForOutput(pattern, timeoutMs = 3_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (pattern.test(outputSinceMark())) return outputSinceMark();
    await sleep(20);
  }
  throw new Error(`Timed out waiting for xev output matching ${pattern}.`);
}

function pointerLocation() {
  const output = run('xdotool', ['getmouselocation', '--shell']);
  return output.split('\n').reduce((acc, line) => {
    const [key, value] = line.split('=');
    if (key === 'X' || key === 'Y') acc[key] = Number(value);
    return acc;
  }, {});
}

async function waitForPointer(expected, timeoutMs = 1_000) {
  const deadline = Date.now() + timeoutMs;
  let location = pointerLocation();
  while (Date.now() < deadline && (location.X !== expected.x || location.Y !== expected.y)) {
    await sleep(20);
    location = pointerLocation();
  }
  return location;
}

function activeWindow() {
  return Number.parseInt(run('xdotool', ['getactivewindow']), 10);
}

function listWmctrl() {
  return run('wmctrl', ['-l', '-p', '-G', '-x'])
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const match = /^(0x[0-9a-fA-F]+)\s+(-?\d+)\s+(\d+)\s+(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s*(.*)$/.exec(line);
      if (!match) return null;
      return {
        id: match[1],
        x: Number(match[4]),
        y: Number(match[5]),
        width: Number(match[6]),
        height: Number(match[7]),
        title: match[10],
      };
    })
    .filter(Boolean);
}

async function waitForWindow(title, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const window = listWmctrl().find((item) => item.title.includes(title));
    if (window) return window;
    await sleep(50);
  }
  return undefined;
}

async function focusTarget() {
  await controller.focusWindow(targetWindow.id, context);
  assert.equal(activeWindow(), Number.parseInt(targetWindow.id, 16));
}

async function pointInside(offsetX, offsetY) {
  return {
    x: targetWindow.x + offsetX,
    y: targetWindow.y + offsetY,
  };
}

before(async () => {
  if (!enabled) return;
  originalActive = activeWindow();
  originalPointer = pointerLocation();

  xev = spawn('xev', ['-name', 'BuddyX11Integration', '-geometry', '420x260+120+120'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  xev.stdout.on('data', (chunk) => { xevOutput += chunk.toString(); });
  xev.stderr.on('data', (chunk) => { xevOutput += chunk.toString(); });

  controller = await X11ComputerController.create({
    env: process.env,
    indicator: new HeadlessActivityIndicator(),
    idleIndicatorTimeoutMs: 0,
  });

  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const windows = await controller.listWindows(context);
    targetWindow = windows.find((window) => window.title.includes('BuddyX11Integration'));
    if (targetWindow) break;
    await sleep(50);
  }
  if (!targetWindow) throw new Error('The xev integration window did not appear.');
  const geometry = await waitForWindow('BuddyX11Integration');
  if (!geometry) throw new Error('The xev window geometry was unavailable.');
  Object.assign(targetWindow, geometry);
  await focusTarget();
});

after(async () => {
  if (!enabled) return;
  try {
    if (controller) await controller.dispose();
  } catch {
    // Best-effort cleanup.
  }
  try {
    if (xev) xev.kill('SIGTERM');
  } catch {
    // Best-effort cleanup.
  }
  try {
    run('wmctrl', ['-i', '-a', `0x${originalActive.toString(16).padStart(8, '0')}`]);
  } catch {
    // Best-effort focus restoration.
  }
  try {
    run('xdotool', ['mousemove', String(originalPointer.X), String(originalPointer.Y)]);
  } catch {
    // Best-effort pointer restoration.
  }
});

test('native screen capture reads the real display and rejects out-of-bounds regions', { skip }, async () => {
  const display = parseDisplayGeometry(run('xdotool', ['getdisplaygeometry']));
  const full = await controller.captureScreen(undefined, context);
  assert.equal(full.mimeType, 'image/png');
  assert.equal(full.width, display.width);
  assert.equal(full.height, display.height);
  assert.ok(Buffer.from(full.base64, 'base64').subarray(1, 4).toString('ascii') === 'PNG');

  const region = await controller.captureScreen({ x: 20, y: 30, width: 160, height: 90 }, context);
  assert.equal(region.width, 160);
  assert.equal(region.height, 90);

  await assert.rejects(
    controller.captureScreen({ x: display.width - 10, y: 0, width: 50, height: 50 }, context),
    X11BoundsError,
  );
});

test('native window enumeration and focus operate on the live X11 session', { skip }, async () => {
  const windows = await controller.listWindows(context);
  const target = windows.find((window) => window.id === targetWindow.id);
  assert.ok(target);
  assert.equal(target.title.includes('BuddyX11Integration'), true);

  await focusTarget();
  assert.equal(activeWindow(), Number.parseInt(targetWindow.id, 16));

  await assert.rejects(controller.focusWindow('0x0ffffffe', context), X11WindowNotFoundError);
});

test('native pointer movement, clicks, double-click and drag produce real X events', { skip }, async () => {
  await focusTarget();
  const start = await pointInside(100, 80);
  await controller.movePointer(start, context);
  const moved = await waitForPointer(start);
  assert.equal(moved.X, start.x);
  assert.equal(moved.Y, start.y);

  markOutput();
  await controller.clickPointer('left', 1, context);
  const single = await waitForOutput(/ButtonPress event[\s\S]*?button 1/);
  assert.match(single, /ButtonRelease event/);

  markOutput();
  await controller.clickPointer('right', 2, context);
  const double = await waitForOutput(/ButtonPress event[\s\S]*?button 3[\s\S]*?ButtonPress event/);
  assert.equal((double.match(/ButtonPress event/g) ?? []).length, 2);

  const end = await pointInside(240, 150);
  markOutput();
  await controller.dragPointer(start, end, 'left', context);
  const drag = await waitForOutput(/ButtonPress event[\s\S]*?ButtonRelease event/);
  assert.match(drag, /MotionNotify event/);
  const afterDrag = await waitForPointer(end);
  assert.equal(afterDrag.X, end.x);
  assert.equal(afterDrag.Y, end.y);
});

test('native horizontal and vertical scrolling emit wheel button events', { skip }, async () => {
  await focusTarget();
  const center = await pointInside(160, 110);
  await controller.movePointer(center, context);

  markOutput();
  await controller.scrollPointer(0, 120, context);
  await waitForOutput(/ButtonPress event[\s\S]*?button 5/);

  markOutput();
  await controller.scrollPointer(0, -120, context);
  await waitForOutput(/ButtonPress event[\s\S]*?button 4/);

  markOutput();
  await controller.scrollPointer(240, 0, context);
  await waitForOutput(/ButtonPress event[\s\S]*?button 7/);
});

test('native keyboard typing and shortcuts reach the focused window', { skip }, async () => {
  await focusTarget();
  markOutput();
  await controller.typeText('buddy123', context);
  const typed = await waitForOutput(/keysym 0x79, y/);
  assert.match(typed, /keysym 0x62, b/);
  assert.match(typed, /keysym 0x75, u/);
  assert.match(typed, /keysym 0x64, d/);
  assert.match(typed, /keysym 0x31, 1/);
  assert.match(typed, /keysym 0x32, 2/);
  assert.match(typed, /keysym 0x33, 3/);

  markOutput();
  await controller.pressKeys(['CTRL', 'L'], context);
  const shortcut = await waitForOutput(/keysym 0x6c, l/);
  assert.match(shortcut, /Control_L/);

  markOutput();
  await controller.pressKeys(['ENTER'], context);
  await waitForOutput(/keysym 0xff0d, Return/);
});

test('emergency stop cancels an in-flight native action and requires reset', { skip }, async () => {
  await focusTarget();
  const pending = controller.typeText('x'.repeat(4_000), context);
  await sleep(200);
  controller.stop('integration test stop');

  await assert.rejects(pending, X11EmergencyStopError);
  assert.equal(controller.isStopped, true);
  await assert.rejects(controller.movePointer({ x: 1, y: 1 }, context), X11EmergencyStopError);

  controller.reset();
  await controller.movePointer(await pointInside(40, 40), context);
  assert.equal(controller.isStopped, false);
});

test('visible yad indicator is shown and its Stop button halts control', { skip: skip || (hasCommand('yad') ? false : 'yad is not installed') }, async () => {
  const indicatorController = await X11ComputerController.create({
    env: process.env,
    idleIndicatorTimeoutMs: 5_000,
  });
  try {
    await indicatorController.movePointer(await pointInside(60, 60), context);
    const banner = await waitForWindow('Buddy is controlling this computer');
    assert.ok(banner);

    run('xdotool', [
      'mousemove',
      String(banner.x + banner.width - 45),
      String(banner.y + banner.height - 22),
      'click', '1',
    ]);

    const deadline = Date.now() + 3_000;
    while (Date.now() < deadline && !indicatorController.isStopped) await sleep(50);
    assert.equal(indicatorController.isStopped, true);
    await assert.rejects(
      indicatorController.movePointer(await pointInside(60, 60), context),
      X11EmergencyStopError,
    );
  } finally {
    await indicatorController.dispose();
  }
});
