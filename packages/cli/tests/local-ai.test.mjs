import test from "node:test";
import assert from "node:assert/strict";
import {
  detectLocalAiHardware,
  installLocalAiProviderConfig,
  localAiDataDirectory,
  parseHuggingFaceFiles,
  parseLlamaCpuRelease,
  validateArchiveEntries,
} from "../dist/local-ai.js";

const MODEL_FILE = "Qwen3VL-2B-Instruct-Q4_K_M.gguf";
const MMPROJ_FILE = "mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf";

test("local AI selects a pinned official CPU llama.cpp runtime with a SHA-256 digest", () => {
  const release = parseLlamaCpuRelease([
    {
      tag_name: "b1234",
      assets: [
        {
          name: "llama-b1234-bin-ubuntu-x64.tar.gz",
          size: 24_000_000,
          digest: "sha256:" + "a".repeat(64),
          browser_download_url: "https://github.com/ggml-org/llama.cpp/releases/download/b1234/llama-b1234-bin-ubuntu-x64.tar.gz",
        },
      ],
    },
  ]);
  assert.equal(release.version, "b1234");
  assert.equal(release.asset.sha256, "a".repeat(64));
  assert.throws(() => parseLlamaCpuRelease([{
    tag_name: "b1234",
    assets: [{
      name: "llama-b1234-bin-ubuntu-x64.tar.gz",
      size: 24_000_000,
      digest: "",
      browser_download_url: "https://github.com/ggml-org/llama.cpp/releases/download/b1234/runtime.tar.gz",
    }],
  }]), /SHA-256/i);
});

test("local AI pins the Qwen model revision and validates both GGUF hashes and sizes", () => {
  const files = parseHuggingFaceFiles({
    sha: "b".repeat(40),
    files: [
      { path: MODEL_FILE, size: 1_110_000_000, lfs: { oid: "c".repeat(64) } },
      { path: MMPROJ_FILE, size: 445_000_000, lfs: { oid: "d".repeat(64) } },
    ],
  });
  assert.equal(files.repositorySha, "b".repeat(40));
  assert.equal(files.model.sha256, "c".repeat(64));
  assert.equal(files.mmproj.size, 445_000_000);
  assert.throws(() => parseHuggingFaceFiles({
    sha: "b".repeat(40),
    files: [{ path: MODEL_FILE, size: 12, lfs: { oid: "c".repeat(64) } }],
  }), /metadata|size/i);
});

test("archive extraction rejects absolute paths and traversal entries", () => {
  assert.doesNotThrow(() => validateArchiveEntries(["bin/llama-server", "lib/libggml.so"]));
  assert.throws(() => validateArchiveEntries(["../outside"]), /traversal/i);
  assert.throws(() => validateArchiveEntries(["/etc/passwd"]), /absolute/i);
  assert.throws(() => validateArchiveEntries(["C:\\Windows\\system32"]), /absolute/i);
});

test("local AI files stay under the user's data directory", () => {
  assert.equal(localAiDataDirectory({ BUDDY_DATA_DIR: "/tmp/buddy-data" }), "/tmp/buddy-data/local-ai");
});

test("first-run hardware detection can be disabled without modifying system state", () => {
  const profile = detectLocalAiHardware({ BUDDY_LOCAL_AI_DISABLE: "1" });
  assert.equal(profile.supported, false);
  assert.match(profile.reason ?? "", /disabled/i);
});

test("registering local AI preserves other provider settings and selects only tested capabilities", async () => {
  const input = {
    version: 1,
    provider: "openai",
    model: "gpt-test",
    providers: {
      openai: { baseUrl: "https://api.openai.com/v1", label: "OpenAI" },
    },
    computer: { mode: "libre" },
  };
  const result = await installLocalAiProviderConfig(input, "qwen-local-id", ["chat", "vision"]);
  assert.equal(result.provider, "buddy-local");
  assert.equal(result.model, "qwen-local-id");
  assert.deepEqual(result.providers.openai, input.providers.openai);
  assert.equal(result.providers["buddy-local"].baseUrl, "http://127.0.0.1:9931/v1");
  assert.deepEqual(result.providers["buddy-local"].modelCapabilities["qwen-local-id"], ["chat", "vision"]);
  assert.deepEqual(result.computer, input.computer);
});
