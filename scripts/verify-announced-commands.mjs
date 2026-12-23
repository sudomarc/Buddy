#!/usr/bin/env node
// Truth guard (Palier 0): the shipped CLI must actually contain the commands
// the release announces. This exists because v0.7.12 was tagged before the
// local-AI and autonomy/analyze merges, so the published package silently
// lacked `analyze` and `local-ai` while the version number implied otherwise.
//
// Usage:
//   node scripts/verify-announced-commands.mjs <buddy-binary> [--expect-version X.Y.Z]
//   node scripts/verify-announced-commands.mjs -- node packages/cli/dist/main.js
//
// Checks, against the real executable:
//   --version        exits 0; with --expect-version it must print exactly
//                    "buddy <version>"
//   --help           exits 0 and lists `analyze` and `local-ai`
//   analyze --help   exits 0 (command is wired, not just a module on disk)
//   local-ai status  exits 0 and reports install state (no download, ever)
import { spawnSync } from "node:child_process";

const argv = process.argv.slice(2);
let expectVersion;
const command = [];
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i] === "--expect-version") {
    expectVersion = argv[i + 1];
    i += 1;
  } else if (argv[i] === "--") {
    command.push(...argv.slice(i + 1));
    break;
  } else {
    command.push(argv[i]);
  }
}

if (command.length === 0) {
  console.error("usage: verify-announced-commands.mjs <buddy-binary> [--expect-version X.Y.Z]");
  process.exit(2);
}

function run(args) {
  const result = spawnSync(command[0], [...command.slice(1), ...args], {
    encoding: "utf8",
    timeout: 60_000,
    env: { ...process.env, BUDDY_CONFIG_DIR: process.env.BUDDY_CONFIG_DIR ?? "/tmp/buddy-announced-commands-check/config", BUDDY_DATA_DIR: process.env.BUDDY_DATA_DIR ?? "/tmp/buddy-announced-commands-check" },
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error,
  };
}

const failures = [];
function check(label, args, validate) {
  const result = run(args);
  const problem = result.error
    ? `could not run: ${result.error.message}`
    : result.status !== 0
      ? `exited ${result.status}: ${(result.stderr || result.stdout).trim().split("\n")[0] ?? ""}`
      : validate(result.stdout);
  if (problem) {
    failures.push(`${label}: ${problem}`);
    console.error(`FAIL ${label}: ${problem}`);
  } else {
    console.log(`OK   ${label}`);
  }
}

check("--version", ["--version"], (out) => {
  const printed = out.trim();
  if (!/^buddy \S+$/.test(printed)) return `unexpected output '${printed}'`;
  if (expectVersion && printed !== `buddy ${expectVersion}`) {
    return `printed '${printed}', expected 'buddy ${expectVersion}'`;
  }
  return undefined;
});

check("--help lists announced commands", ["--help"], (out) => {
  for (const name of ["analyze", "local-ai", "daemon", "status", "brief", "journal", "memory", "voice", "speak", "listen", "connector", "mail", "calendar", "github", "web", "shell", "mission", "companion", "approval", "initiative", "reset"]) {
    if (!new RegExp(`^\\s+${name}\\s`, "m").test(out)) return `help does not list '${name}'`;
  }
  return undefined;
});

check("analyze --help", ["analyze", "--help"], (out) =>
  /buddy analyze/.test(out) ? undefined : "analyze help does not describe 'buddy analyze'");

check("local-ai status", ["local-ai", "status"], (out) =>
  /^Installed: /m.test(out) ? undefined : "local-ai status does not report install state");


check("daemon --help", ["daemon", "--help"], (out) =>
  /buddy daemon install/.test(out) ? undefined : "daemon help does not describe install");

check("journal", ["journal"], (out) =>
  out.trim().length > 0 ? undefined : "journal printed nothing");

check("memory profile", ["memory", "profile"], (out) =>
  /memory/i.test(out) ? undefined : "memory profile printed nothing recognizable");

check("voice status", ["voice", "status"], (out) =>
  /Speech-to-text:/.test(out) ? undefined : "voice status does not report engines");

check("connector list", ["connector", "list"], (out) =>
  /mail:/.test(out) ? undefined : "connector list does not report connectors");

check("mission list", ["mission", "list"], (out) =>
  out.trim().length > 0 ? undefined : "mission list printed nothing");

check("companion devices", ["companion", "devices"], (out) =>
  out.trim().length > 0 ? undefined : "companion devices printed nothing");

check("initiative stats", ["initiative", "stats"], (out) =>
  /Check-ins:/.test(out) ? undefined : "initiative stats does not report check-ins");

check("providers lists NVIDIA and not custom", ["providers"], (out) => {
  if (!/^nvidia\tNVIDIA\thttps:\/\/integrate\.api\.nvidia\.com\/v1/m.test(out)) return "providers does not list official NVIDIA";
  if (/^custom\t/m.test(out)) return "providers still lists the retired custom provider";
  return undefined;
});

check("reset --dry-run", ["reset", "--dry-run"], (out) =>
  /Dry-run/.test(out) && /SUPPRIMER/.test(out) ? undefined : "reset --dry-run does not list what would be erased");

if (failures.length > 0) {
  console.error(`\nAnnounced-commands check FAILED (${failures.length}): the shipped CLI does not contain what the release announces.`);
  process.exit(1);
}
console.log("\nOK: shipped CLI contains the announced commands (analyze, local-ai status, providers, reset, version).");
