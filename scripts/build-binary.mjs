import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chmod, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { readConsistentVersion } from "./lib/version.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const buildDir = join(root, "build");
const version = await readConsistentVersion(root);

const arch = process.arch === "x64" ? "amd64" : process.arch === "arm64" ? "arm64" : undefined;
if (process.platform !== "linux" || arch === undefined) {
  throw new Error(
    `Self-contained Linux binaries are built on Linux x64/arm64; got ${process.platform}/${process.arch}.`,
  );
}

const entry = join(root, "packages", "cli", "dist", "main.js");
const bundle = join(buildDir, "buddy.cjs");
const blob = join(buildDir, "buddy.blob");
const binary = join(buildDir, "buddy");
const seaConfig = join(buildDir, "sea-config.json");

await mkdir(buildDir, { recursive: true });

await build({
  entryPoints: [entry],
  outfile: bundle,
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  legalComments: "none",
  define: { __BUDDY_VERSION__: JSON.stringify(version) },
  logLevel: "warning",
  // Exclude Playwright and its dependencies from the bundle
  // Playwright has native dependencies and uses dynamic requires that don't work in SEA
  external: [
    "playwright",
    "playwright-core",
    "playwright-core/lib/*",
    "playwright/lib/*",
  ],
});

await writeFile(seaConfig, `${JSON.stringify({
  main: bundle,
  output: blob,
  disableExperimentalSEAWarning: true,
}, null, 2)}\n`);

execFileSync(process.execPath, ["--experimental-sea-config", seaConfig], { stdio: "inherit" });

await copyFile(process.execPath, binary);
execFileSync(
  join(root, "node_modules", ".bin", "postject"),
  [
    binary,
    "NODE_SEA_BLOB",
    blob,
    "--sentinel-fuse",
    "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
  ],
  { stdio: "inherit" },
);
await chmod(binary, 0o755);

const smoke = execFileSync(binary, ["--version"], { encoding: "utf8" }).trim();
if (!smoke.includes(version)) {
  throw new Error(`Binary smoke test returned '${smoke}', expected version ${version}.`);
}

const bytes = await readFile(binary);
const sha256 = createHash("sha256").update(bytes).digest("hex");
await writeFile(join(buildDir, "binary.json"), `${JSON.stringify({
  version,
  arch,
  path: binary,
  size: bytes.length,
  sha256,
}, null, 2)}\n`);

console.log(`Built ${binary} (${arch}, ${(bytes.length / 1024 / 1024).toFixed(1)} MiB)`);
console.log(`sha256 ${sha256}`);
console.log(`smoke: ${smoke}`);
