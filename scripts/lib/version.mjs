import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** Reads the canonical version from the root package and verifies workspaces agree. */
export async function readConsistentVersion(root) {
  const rootPackage = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  const version = rootPackage.version;
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`Root package version '${String(version)}' is not SemVer.`);
  }

  const packages = [
    "cli",
    "computer-macos",
    "computer-wayland",
    "computer-windows",
    "computer-x11",
    "core",
    "desktop",
    "mobile",
  ];
  const manifests = new Map();
  for (const name of packages) {
    const manifest = JSON.parse(await readFile(join(root, "packages", name, "package.json"), "utf8"));
    if (manifest.version !== version) {
      throw new Error(
        `Version drift: packages/${name}/package.json is ${String(manifest.version)} but the root is ${version}.`,
      );
    }
    manifests.set(name, manifest);
  }

  const lock = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8"));
  if (lock.version !== version || lock.packages?.[""]?.version !== version) {
    throw new Error(
      `Version drift: package-lock.json root versions must both be ${version}.`,
    );
  }
  for (const [name, manifest] of manifests) {
    const entry = lock.packages?.[`packages/${name}`];
    if (entry?.version !== version || entry.name !== manifest.name) {
      throw new Error(
        `Version drift: package-lock.json entry packages/${name} must match ${manifest.name}@${version}.`,
      );
    }
  }
  return version;
}

/**
 * Maps a SemVer version to a Debian version. Prereleases use '~' so they sort
 * before the final release (0.2.0-dev -> 0.2.0~dev).
 */
export function toDebianVersion(version) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`'${version}' is not a valid SemVer version.`);
  }
  // A Debian version has at most one hyphen (upstream_version-revision), so a
  // SemVer prerelease such as 0.2.0-dev-1 becomes 0.2.0~dev.1.
  return version.replace(/^(\d+\.\d+\.\d+)-/, "$1~").replace(/-/g, ".");
}
