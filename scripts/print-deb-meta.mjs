import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readConsistentVersion, toDebianVersion } from "./lib/version.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const version = await readConsistentVersion(root);
const binary = JSON.parse(await readFile(join(root, "build", "binary.json"), "utf8"));
if (binary.version !== version) {
  throw new Error(`Binary version ${binary.version} does not match source version ${version}.`);
}
process.stdout.write(`${version} ${toDebianVersion(version)} ${binary.arch}\n`);
