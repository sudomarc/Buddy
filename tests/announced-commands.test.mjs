import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const guard = join(root, "scripts", "verify-announced-commands.mjs");

// A fake CLI shaped like the published v0.7.12 package: the version number
// moved on, but `analyze` and `local-ai` were never in the binary.
const MISSING_COMMANDS_CLI = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === "--version") { console.log("buddy 0.7.12"); process.exit(0); }
if (args[0] === "--help") {
  console.log("Commands:\\n  tui        Start\\n  run        Prompt\\n  doctor     Check");
  process.exit(0);
}
console.error("Unknown command '" + args[0] + "'.");
process.exit(1);
`;

const COMPLETE_CLI = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === "--version") { console.log("buddy 0.7.13"); process.exit(0); }
if (args[0] === "--help") {
  console.log("Commands:\\n  analyze    Report\\n  local-ai   Local model\\n  daemon     Presence\\n  status     State\\n  brief      Brief\\n  journal    Journal\\n  memory     Memory\\n  voice      Voice\\n  speak      Speak\\n  listen     Listen\\n  connector  Connect\\n  mail       Mail\\n  calendar   Calendar\\n  github     GitHub\\n  web        Web\\n  shell      Shell\\n  mission    Mission\\n  companion  Phone\\n  approval   Approval\\n  initiative Initiative\\n  reset      Factory reset");
  process.exit(0);
}
if (args[0] === "analyze" && args[1] === "--help") {
  console.log("Usage:\\n  buddy analyze [--json]");
  process.exit(0);
}
if (args[0] === "local-ai" && args[1] === "status") {
  console.log("Supported: true\\nInstalled: false\\nRunning: false");
  process.exit(0);
}
if (args[0] === "daemon" && args[1] === "--help") {
  console.log("Usage:\\n  buddy daemon install --yes");
  process.exit(0);
}
if (args[0] === "initiative") { console.log("Check-ins: 07:30"); process.exit(0); }
if (args[0] === "companion") { console.log("No paired devices."); process.exit(0); }
if (args[0] === "mission") { console.log("No missions."); process.exit(0); }
if (args[0] === "connector") { console.log("mail: never"); process.exit(0); }
if (args[0] === "voice") { console.log("Speech-to-text: provider"); process.exit(0); }
if (args[0] === "memory") { console.log("Memory is empty."); process.exit(0); }
if (args[0] === "journal") { console.log("Journal is empty."); process.exit(0); }
if (args[0] === "providers") { console.log("nvidia\\tNVIDIA\\thttps://integrate.api.nvidia.com/v1"); process.exit(0); }
if (args[0] === "reset" && args[1] === "--dry-run") { console.log("SUPPRIMER  /tmp/buddy\\nDry-run : rien n'a été supprimé"); process.exit(0); }
console.error("Unknown command '" + args[0] + "'.");
process.exit(1);
`;

async function withFakeCli(source, fn) {
  const dir = await mkdtemp(join(tmpdir(), "buddy-announced-"));
  try {
    const fake = join(dir, "buddy");
    await writeFile(fake, source);
    await chmod(fake, 0o755);
    return fn(fake);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function runGuard(fake, extra = []) {
  return spawnSync("node", [guard, fake, ...extra], { encoding: "utf8" });
}

test("announced-commands guard fails when analyze/local-ai are missing from the binary", async () => {
  await withFakeCli(MISSING_COMMANDS_CLI, (fake) => {
    const result = runGuard(fake, ["--expect-version", "0.7.13"]);
    assert.notEqual(result.status, 0, "guard must reject a package missing announced commands");
    assert.match(result.stderr, /FAIL --help lists announced commands/);
    assert.match(result.stderr, /FAIL analyze --help/);
    assert.match(result.stderr, /FAIL local-ai status/);
  });
});

test("announced-commands guard passes a CLI that contains the announced commands", async () => {
  await withFakeCli(COMPLETE_CLI, (fake) => {
    const result = runGuard(fake, ["--expect-version", "0.7.13"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /OK: shipped CLI contains the announced commands/);
  });
});

test("announced-commands guard fails on a version mismatch", async () => {
  await withFakeCli(COMPLETE_CLI, (fake) => {
    const result = runGuard(fake, ["--expect-version", "9.9.9"]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /FAIL --version/);
  });
});
