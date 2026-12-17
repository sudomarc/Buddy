import test from "node:test";
import assert from "node:assert/strict";
import { extractKey } from "../dist/tui/keys.js";

test("Ctrl+K is parsed as a stop key", () => {
  const extracted = extractKey("\u000b");
  assert.deepEqual(extracted, { key: { name: "ctrl+k" }, length: 1 });
});
