import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTools } from "../dist/tools.js";
import { ComputerActionLog } from "../dist/computer/guard.js";
import { isPrivateAddress, validateWebUrl, resolvePublicHost, fetchWebText } from "../dist/capabilities/web.js";
import { describeAuditedTarget } from "../dist/tool-journal.js";

test("CLI exposes write/delete/shell/web tools only in interactive capability mode and asks every time", async () => {
  const root = await mkdtemp(join(tmpdir(), "buddy-cap-"));
  try {
    const disabled = createTools();
    for (const name of ["fs_write", "fs_delete", "shell_run", "web_fetch"]) {
      assert.equal(disabled.tools.get(name), undefined, name + " is hidden by default");
    }

    const { tools, policy } = createTools({ allowedRoots: [root], enableFilesystem: true });
    for (const [name, risk] of [
      ["fs_write", "sensitive"],
      ["fs_delete", "destructive"],
      ["shell_run", "destructive"],
      ["web_fetch", "sensitive"],
    ]) {
      assert.ok(tools.get(name), name + " is registered");
      const decision = policy.evaluate(name, risk);
      assert.equal(decision.requiresConfirmation, true, name + " requires confirmation");
      assert.equal(decision.allowed, false);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("fs_write creates nested files inside the allowed root and blocks escapes", async () => {
  const root = await mkdtemp(join(tmpdir(), "buddy-write-"));
  const outside = await mkdtemp(join(tmpdir(), "buddy-out-"));
  try {
    const { tools } = createTools({ allowedRoots: [root], enableFilesystem: true, maxWriteBytes: 20 });
    const write = tools.get("fs_write");

    const result = await write.execute({ path: "nested/dir/hello.txt", content: "bonjour" }, { userId: "test" });
    assert.equal(result.type, "write");
    assert.equal(await readFile(join(root, "nested", "dir", "hello.txt"), "utf8"), "bonjour");

    await write.execute({ path: "nested/dir/hello.txt", content: "updated" }, { userId: "test" });
    assert.equal(await readFile(join(root, "nested", "dir", "hello.txt"), "utf8"), "updated");

    await assert.rejects(write.execute({ path: "big.txt", content: "x".repeat(21) }, { userId: "test" }), /write limit/i);
    await assert.rejects(write.execute({ path: ".env", content: "secret" }, { userId: "test" }), /blocked/i);
    await assert.rejects(write.execute({ path: join(outside, "escape.txt"), content: "x" }, { userId: "test" }), /outside/i);
    await assert.rejects(write.execute({ path: "../escape.txt", content: "x" }, { userId: "test" }), /outside/i);

    await symlink(outside, join(root, "linked-dir"));
    await assert.rejects(write.execute({ path: "linked-dir/escape.txt", content: "x" }, { userId: "test" }), /outside/i);
    await writeFile(join(root, "existing.txt"), "old");
    await symlink(join(root, "existing.txt"), join(root, "link.txt"));
    await assert.rejects(write.execute({ path: "link.txt", content: "new" }, { userId: "test" }), /symbolic link/i);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test("fs_delete deletes inside the root and refuses roots, directories without recursive and symlinks", async () => {
  const root = await mkdtemp(join(tmpdir(), "buddy-delete-"));
  const outside = await mkdtemp(join(tmpdir(), "buddy-del-out-"));
  try {
    const { tools } = createTools({ allowedRoots: [root], enableFilesystem: true });
    const del = tools.get("fs_delete");
    await writeFile(join(root, "a.txt"), "a");
    await mkdir(join(root, "folder"));
    await writeFile(join(root, "folder", "b.txt"), "b");
    await writeFile(join(outside, "keep.txt"), "keep");
    await symlink(join(outside, "keep.txt"), join(root, "link.txt"));

    const deleted = await del.execute({ path: "a.txt" }, { userId: "test" });
    assert.equal(deleted.success, true);
    await assert.rejects(stat(join(root, "a.txt")));

    await assert.rejects(del.execute({ path: "folder" }, { userId: "test" }), /recursive/i);
    await assert.rejects(del.execute({ path: "." }, { userId: "test" }), /root/i);
    await assert.rejects(del.execute({ path: "link.txt" }, { userId: "test" }), /symbolic link/i);
    assert.equal(await readFile(join(outside, "keep.txt"), "utf8"), "keep");

    const recursive = await del.execute({ path: "folder", recursive: true }, { userId: "test" });
    assert.equal(recursive.success, true);
    await assert.rejects(stat(join(root, "folder")));
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test("shell_run executes inside the root with minimal env, bounds output and enforces timeout", async () => {
  const root = await mkdtemp(join(tmpdir(), "buddy-shell-"));
  const outside = await mkdtemp(join(tmpdir(), "buddy-shell-out-"));
  const previousSecret = process.env.BUDDY_TEST_SECRET;
  process.env.BUDDY_TEST_SECRET = "should-not-leak";
  try {
    const { tools } = createTools({
      allowedRoots: [root],
      enableFilesystem: true,
      shellTimeoutMs: 5_000,
      maxShellOutputBytes: 16,
    });
    const shell = tools.get("shell_run");

    const ok = await shell.execute({ command: "printf 'hello'; printf 'err' >&2" }, { userId: "test" });
    assert.equal(ok.exitCode, 0);
    assert.equal(ok.stdout, "hello");
    assert.equal(ok.stderr, "err");
    assert.equal(ok.timedOut, false);

    const env = await shell.execute({ command: "printf '%s' \"$BUDDY_TEST_SECRET\"" }, { userId: "test" });
    assert.equal(env.stdout, "");

    const truncated = await shell.execute({ command: "printf '12345678901234567890'" }, { userId: "test" });
    assert.equal(truncated.truncated, true);
    assert.ok(Buffer.byteLength(truncated.stdout) <= 16);

    const timedOut = await shell.execute({ command: "sleep 5", timeoutMs: 100 }, { userId: "test" });
    assert.equal(timedOut.timedOut, true);
    assert.equal(timedOut.exitCode, null);

    await assert.rejects(
      shell.execute({ command: "pwd", cwd: outside }, { userId: "test" }),
      /outside/i,
    );
  } finally {
    if (previousSecret === undefined) delete process.env.BUDDY_TEST_SECRET;
    else process.env.BUDDY_TEST_SECRET = previousSecret;
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test("web_fetch URL validation and SSRF guards", async () => {
  assert.throws(() => validateWebUrl("http://example.com"), /HTTPS/i);
  assert.throws(() => validateWebUrl("ftp://example.com"), /HTTPS/i);
  assert.throws(() => validateWebUrl("not a url"), /HTTPS/i);
  assert.throws(() => validateWebUrl("https://user:pass@example.com"), /credentials/i);
  assert.throws(() => validateWebUrl("https://example.com:8443/"), /443/i);

  const valid = validateWebUrl("https://example.com/path?q=1");
  assert.equal(valid.hostname, "example.com");

  for (const address of ["127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.1", "169.254.1.1", "0.0.0.0", "224.0.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "0:0:0:0:0:ffff:10.0.0.1"]) {
    assert.equal(isPrivateAddress(address), true, address + " is private/reserved");
  }
  for (const address of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) {
    assert.equal(isPrivateAddress(address), false, address + " is public");
  }

  await assert.rejects(resolvePublicHost("127.0.0.1"), /private|reserved|local/i);
  await assert.rejects(resolvePublicHost("localhost"), /private|reserved|local|resolve/i);
  await assert.rejects(
    fetchWebText("https://127.0.0.1/", { timeoutMs: 1_000, maxBytes: 1_024 }),
    /private|reserved|local/i,
  );
});

test("capability actions are journaled without content, command or query secrets", async () => {
  const root = await mkdtemp(join(tmpdir(), "buddy-journal-"));
  try {
    const log = new ComputerActionLog(join(root, "actions.log"));
    const { tools } = createTools({ allowedRoots: [root], enableFilesystem: true, journal: log });

    await tools.get("fs_write").execute({ path: "note.txt", content: "CONTENT_SECRET_123" }, { userId: "test" });
    await tools.get("shell_run").execute({ command: "printf 'SHELL_SECRET_456'" }, { userId: "test" });
    await assert.rejects(
      tools.get("web_fetch").execute({ url: "https://127.0.0.1/path?token=URL_SECRET_789" }, { userId: "test" }),
    );

    const raw = await readFile(join(root, "actions.log"), "utf8");
    assert.ok(raw.includes('"fs_write"'));
    assert.ok(raw.includes('"shell_run"'));
    assert.ok(raw.includes('"web_fetch"'));
    assert.ok(raw.includes('"decision":"executed"'));
    assert.ok(!raw.includes("CONTENT_SECRET_123"));
    assert.ok(!raw.includes("SHELL_SECRET_456"));
    assert.ok(!raw.includes("URL_SECRET_789"));
    assert.ok(raw.includes("note.txt"));

    const target = describeAuditedTarget("shell_run", { command: "echo TOKEN=abc123", cwd: "." });
    assert.ok(!target.includes("abc123"));
    assert.ok(target.includes("sha256="));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
