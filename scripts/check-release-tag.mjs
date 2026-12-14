import { readConsistentVersion } from "./lib/version.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME;
if (!tag) {
  console.error("Usage: node scripts/check-release-tag.mjs <tag>");
  process.exit(2);
}
const version = await readConsistentVersion(root);
const expected = `v${version}`;
if (tag !== expected) {
  console.error(`Release tag '${tag}' does not match package version (expected '${expected}').`);
  process.exit(1);
}
console.log(`Release tag ${tag} matches the canonical version ${version}.`);
