import test from "node:test";
import assert from "node:assert/strict";
import { describeToolAction, describeToolArguments, summarizeToolResult } from "../dist/tui/activity.js";

test("filesystem actions are described without leaking internal tool names or JSON", () => {
  const action = describeToolAction("fs_read", { path: "README.md", encoding: "utf8" });
  assert.equal(action, 'Read file · "README.md"');
  assert.equal(action.includes("fs_read"), false);
  assert.equal(action.includes("{"), false);
});

test("directory results are summarized and show a bounded readable listing", () => {
  const result = summarizeToolResult("fs_list", JSON.stringify({
    type: "list",
    path: "/home/marco",
    entries: [
      { name: "Projects", isDirectory: true, size: 4096 },
      { name: "server.log", isDirectory: false, size: 128417 },
      { name: "Documents", isDirectory: true, size: 4096 },
    ],
  }));
  assert.equal(result[0], "3 entries · 2 folders · 1 file");
  assert.match(result[1], /Folder · "Projects"/);
  assert.match(result[2], /File · "server.log" · 125.4 KiB/);
});

test("large directory results never flood the terminal", () => {
  const entries = Array.from({ length: 20 }, (_, index) => ({
    name: "file-" + index,
    isDirectory: false,
    size: 1,
  }));
  const result = summarizeToolResult("fs_list", JSON.stringify({ entries }));
  assert.equal(result.length, 10);
  assert.equal(result.at(-1), "and 12 more entries");
});

test("credential-like arguments are masked in approval details", () => {
  const details = describeToolArguments({
    path: "config.json",
    apiKey: "do-not-display",
    privateKey: "private-key-value",
    query: "token",
  });
  assert.deepEqual(details, [
    'path: "config.json"',
    "api Key: [hidden]",
    "private Key: [hidden]",
    'query: "token"',
  ]);
  assert.equal(details.join("\n").includes("do-not-display"), false);
  assert.equal(details.join("\n").includes("private-key-value"), false);
});

test("unstructured tool errors remain readable and have terminal controls removed", () => {
  const result = summarizeToolResult("custom", "Could not read file\u001b[31m");
  assert.deepEqual(result, ["Could not read file"]);
});
