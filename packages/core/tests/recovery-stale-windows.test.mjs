import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryOperationStore, RecoveryManager, createRecoveryManager } from '../dist/index.js';

// Mock ComputerController for testing
class MockComputerController {
  #windows = new Map();

  addWindow(id, title) {
    this.#windows.set(id, { id, title });
  }

  removeWindow(id) {
    this.#windows.delete(id);
  }

  async listWindows() {
    return Array.from(this.#windows.values());
  }
}

test('Recovery manager detects stale windows', async () => {
  const store = new InMemoryOperationStore();
  const recoveryManager = createRecoveryManager({ autoRecoverOnStartup: false }, store);

  const computerController = new MockComputerController();
  computerController.addWindow("window-1", "Test Window");
  computerController.addWindow("window-2", "Another Window");

  // Set the computer controller on the recovery manager
  recoveryManager.setComputerController(computerController);

  // Create an operation targeting window-1
  const operationId = await recoveryManager.startOperation(
    "browser_action",
    "Click button in window-1",
    {
      toolName: "computer_click_pointer",
      arguments: { x: 100, y: 200 },
      metadata: { windowId: "window-1" },
    }
  );

  // Update to interrupted
  await recoveryManager.updateOperation(operationId, { status: "interrupted" });

  // Now remove window-1
  computerController.removeWindow("window-1");

  // Try to retry - should detect stale window
  const result = await recoveryManager.retryOperation(operationId);

  // Should fail because window no longer exists
  assert.strictEqual(result.success, false);
  assert.ok(result.error?.includes("Window no longer exists") || result.error?.includes("stale"));
});

test('Recovery manager allows recovery when window exists', async () => {
  const store = new InMemoryOperationStore();
  const recoveryManager = createRecoveryManager({ autoRecoverOnStartup: false }, store);

  const computerController = new MockComputerController();
  computerController.addWindow("window-1", "Test Window");

  // Set the computer controller on the recovery manager
  recoveryManager.setComputerController(computerController);

  // Create an operation targeting window-1
  const operationId = await recoveryManager.startOperation(
    "browser_action",
    "Click button in window-1",
    {
      toolName: "computer_click_pointer",
      arguments: { x: 100, y: 200 },
      metadata: { windowId: "window-1" },
    }
  );

  // Update to interrupted
  await recoveryManager.updateOperation(operationId, { status: "interrupted" });

  // Window still exists - should succeed
  const result = await recoveryManager.retryOperation(operationId);

  assert.strictEqual(result.success, true);
  // newOperationId is only set when resuming from checkpoint
  assert.ok(result.operationId || result.newOperationId);
});

test('Recovery manager handles operations without windowId', async () => {
  const store = new InMemoryOperationStore();
  const recoveryManager = createRecoveryManager({ autoRecoverOnStartup: false }, store);

  // Create an operation without windowId
  const operationId = await recoveryManager.startOperation(
    "file_operation",
    "Read file",
    {
      toolName: "file_read",
      arguments: { path: "/test/file.txt" },
    }
  );

  // Update to interrupted
  await recoveryManager.updateOperation(operationId, { status: "interrupted" });

  // Should succeed since no window to validate
  const result = await recoveryManager.retryOperation(operationId);

  assert.strictEqual(result.success, true);
  assert.ok(result.operationId || result.newOperationId);
});

test('Recovery manager fails closed when a window cannot be validated', async () => {
  const store = new InMemoryOperationStore();
  const recoveryManager = createRecoveryManager({ autoRecoverOnStartup: false }, store);
  const operationId = await recoveryManager.startOperation(
    'browser_action',
    'Click a control in a window',
    {
      toolName: 'computer_click_pointer',
      arguments: { x: 1, y: 1 },
      metadata: { windowId: 'unknown-window' },
    },
  );
  await recoveryManager.updateOperation(operationId, { status: 'interrupted' });

  const result = await recoveryManager.retryOperation(operationId);
  assert.equal(result.success, false);
  assert.match(result.error, /window no longer exists/i);
});
