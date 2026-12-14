import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentRuntime, PermissionPolicy, registerComputerTools, ToolArgumentValidationError, ToolRegistry } from '../dist/index.js';

function createComputerController() {
  const calls = [];
  return {
    calls,
    async captureScreen(region, context) { calls.push({ action: 'captureScreen', region, userId: context.userId }); return { id: 'frame-1', width: 800, height: 600, mimeType: 'image/png', base64: 'aGVsbG8=', capturedAt: '2026-12-13T00:00:00.000Z' }; },
    async movePointer(point, context) { calls.push({ action: 'movePointer', point, userId: context.userId }); },
    async clickPointer(button, clickCount, context) { calls.push({ action: 'clickPointer', button, clickCount, userId: context.userId }); },
    async dragPointer(from, to, button, context) { calls.push({ action: 'dragPointer', from, to, button, userId: context.userId }); },
    async scrollPointer(deltaX, deltaY, context) { calls.push({ action: 'scrollPointer', deltaX, deltaY, userId: context.userId }); },
    async typeText(text, context) { calls.push({ action: 'typeText', text, userId: context.userId }); },
    async pressKeys(keys, context) { calls.push({ action: 'pressKeys', keys, userId: context.userId }); },
    async listWindows(context) { calls.push({ action: 'listWindows', userId: context.userId }); return []; },
    async focusWindow(windowId, context) { calls.push({ action: 'focusWindow', windowId, userId: context.userId }); },
    stop() { calls.push({ action: 'stop' }); },
    reset() { calls.push({ action: 'reset' }); },
  };
}

test('computer tools are sensitive and denied by the default policy', async () => {
  const controller = createComputerController();
  const tools = new ToolRegistry();
  registerComputerTools(tools, controller);
  assert.equal(tools.definitions().length, 9);
  assert.equal(tools.get('computer_click_pointer').risk, 'sensitive');
  const provider = {
    id: 'fake', listModels: async () => [],
    complete: async () => ({ message: { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'computer_click_pointer', arguments: { button: 'left' } }] }, finishReason: 'tool_calls' }),
  };
  const runtime = new AgentRuntime(provider, tools, new PermissionPolicy());
  await assert.rejects(runtime.run({ userId: 'alice', model: 'test', messages: [{ role: 'user', content: 'click' }] }), /not permitted/);
  assert.equal(controller.calls.length, 0);
});

test('computer tools dispatch validated actions with user context', async () => {
  const controller = createComputerController();
  const tools = new ToolRegistry();
  registerComputerTools(tools, controller);
  const context = { userId: 'alice' };
  await tools.get('computer_move_pointer').execute({ x: 120, y: 240 }, context);
  await tools.get('computer_click_pointer').execute({ button: 'right', clickCount: 2 }, context);
  await tools.get('computer_type_text').execute({ text: 'Buddy' }, context);
  await tools.get('computer_press_keys').execute({ keys: ['CTRL', 'L'] }, context);
  assert.equal(controller.calls.length, 4);
  assert.deepEqual(controller.calls[0], { action: 'movePointer', point: { x: 120, y: 240 }, userId: 'alice' });
});

test('computer actions reject invalid coordinates, keys and unexpected arguments', async () => {
  const controller = createComputerController();
  const tools = new ToolRegistry();
  registerComputerTools(tools, controller);
  const context = { userId: 'alice' };
  await assert.rejects(tools.get('computer_move_pointer').execute({ x: -1, y: 2 }, context), ToolArgumentValidationError);
  await assert.rejects(tools.get('computer_press_keys').execute({ keys: ['CTRL', 'LAUNCH_SHELL'] }, context), /Unsupported key name/);
  await assert.rejects(tools.get('computer_type_text').execute({ text: 'hi', command: 'rm -rf /' }, context), ToolArgumentValidationError);
  await assert.rejects(tools.get('computer_scroll_pointer').execute({ deltaX: 0, deltaY: 0 }, context), /non-zero/);
  assert.equal(controller.calls.length, 0);
});

test('screen capture returns image bytes and validates region bounds', async () => {
  const controller = createComputerController();
  const tools = new ToolRegistry();
  registerComputerTools(tools, controller);
  const context = { userId: 'alice' };
  const frame = await tools.get('computer_capture_screen').execute({}, context);
  assert.equal(frame.mimeType, 'image/png');
  assert.equal(frame.base64, 'aGVsbG8=');
  await assert.rejects(tools.get('computer_capture_screen').execute({ region: { x: 32760, y: 0, width: 20, height: 10 } }, context), /extends beyond/);
  assert.equal(controller.calls.length, 1);
});
