import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTools } from "../dist/tools.js";

test("CLI exposes scoped filesystem inspection tools and requires approval", async () => {
  const root = await mkdtemp(join(tmpdir(), "buddy-tools-"));
  try {
    await mkdir(join(root, "src"));
    await writeFile(join(root, "README.md"), "BUDDY test project");
    await writeFile(join(root, "src", "service.ts"), "export const value = 42;");
    await writeFile(join(root, ".env"), "TOKEN=not-for-the-model");

    const { tools, policy } = createTools({ allowedRoots: [root], enableFilesystem: true });
    for (const name of ["fs_read", "fs_list", "fs_stat", "fs_search"]) {
      assert.ok(tools.get(name), name + " is registered");
      assert.equal(policy.evaluate(name, "sensitive").requiresConfirmation, true);
    }

    const read = tools.get("fs_read");
    const result = await read.execute({ path: "README.md" }, { userId: "test" });
    assert.equal(result.content, "BUDDY test project");

    const list = tools.get("fs_list");
    const listing = await list.execute({ path: "src" }, { userId: "test" });
    assert.ok(listing.entries.some((entry) => entry.name === "service.ts"));

    const search = tools.get("fs_search");
    const matches = await search.execute({ path: "src", query: "service" }, { userId: "test" });
    assert.ok(matches.results.some((entry) => entry.matches.includes("service.ts")));

    const stat = tools.get("fs_stat");
    const info = await stat.execute({ path: "README.md" }, { userId: "test" });
    assert.equal(info.info.isDirectory, false);

    await assert.rejects(read.execute({ path: ".env" }, { userId: "test" }), /credential|secret/i);
    await assert.rejects(
      list.execute({ path: ".", recursive: true }, { userId: "test" }),
      /recursive/i,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("CLI rejects paths and symlinks whose canonical targets escape the allowed root", async () => {
  const root = await mkdtemp(join(tmpdir(), "buddy-root-"));
  const outside = await mkdtemp(join(tmpdir(), "buddy-outside-"));
  try {
    await writeFile(join(outside, "secret.txt"), "outside");
    await symlink(join(outside, "secret.txt"), join(root, "escape.txt"));

    const { tools } = createTools({ allowedRoots: [root], enableFilesystem: true });
    const read = tools.get("fs_read");
    await assert.rejects(
      read.execute({ path: join(outside, "secret.txt") }, { userId: "test" }),
      /outside/i,
    );
    await assert.rejects(
      read.execute({ path: "escape.txt" }, { userId: "test" }),
      /outside/i,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test("CLI enforces configured read-size limits", async () => {
  const root = await mkdtemp(join(tmpdir(), "buddy-size-"));
  try {
    await writeFile(join(root, "large.txt"), "123456789");
    const { tools } = createTools({ allowedRoots: [root], maxReadBytes: 8, enableFilesystem: true });
    await assert.rejects(
      tools.get("fs_read").execute({ path: "large.txt" }, { userId: "test" }),
      /read limit/i,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("filesystem tools are not exposed to non-interactive or desktop compositions by default", () => {
  const { tools } = createTools();
  assert.equal(tools.get("fs_read"), undefined);
  assert.equal(tools.get("fs_list"), undefined);
});

test('native computer tools are registered only when a controller is supplied and all require confirmation', () => {
  const controller = {
    captureScreen: async () => ({}),
    movePointer: async () => undefined,
    clickPointer: async () => undefined,
    dragPointer: async () => undefined,
    scrollPointer: async () => undefined,
    typeText: async () => undefined,
    pressKeys: async () => undefined,
    listWindows: async () => [],
    focusWindow: async () => undefined,
    stop: () => undefined,
    reset: () => undefined,
  };
  const { tools, policy } = createTools({
    enableFilesystem: true,
    computerController: controller,
    computerMode: "demande",
  });
  for (const name of [
    'computer_capture_screen', 'computer_move_pointer', 'computer_click_pointer',
    'computer_drag_pointer', 'computer_scroll_pointer', 'computer_type_text',
    'computer_press_keys', 'computer_list_windows', 'computer_focus_window',
  ]) {
    assert.ok(tools.get(name), name + ' is registered');
    assert.equal(policy.evaluate(name, 'sensitive').requiresConfirmation, true, name + ' requires confirmation');
  }
});
