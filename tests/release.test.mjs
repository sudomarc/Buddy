import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readConsistentVersion, toDebianVersion } from "../scripts/lib/version.mjs";
import { renderSiteHtml } from "../scripts/lib/site.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("SemVer maps to an ordered Debian version", () => {
  assert.equal(toDebianVersion("0.1.0"), "0.1.0");
  assert.equal(toDebianVersion("0.2.0-dev"), "0.2.0~dev");
  assert.equal(toDebianVersion("0.2.0-dev-1"), "0.2.0~dev.1");
  assert.equal(toDebianVersion("1.0.0+build.5"), "1.0.0+build.5");
  assert.throws(() => toDebianVersion("1.0"), /not a valid SemVer/);
  assert.throws(() => toDebianVersion("1.0.0-"), /not a valid SemVer/);

  const dpkg = spawnSync("dpkg", ["--compare-versions", "0.2.0~dev", "lt", "0.2.0"]);
  if (dpkg.error === undefined) {
    assert.equal(dpkg.status, 0, "dpkg must order 0.2.0~dev before 0.2.0");
    assert.equal(spawnSync("dpkg", ["--compare-versions", "0.2.0~dev", "gt", "0.1.9"]).status, 0);
  }
});

test("the canonical version and workspace versions agree", async () => {
  const version = await readConsistentVersion(root);
  assert.match(version, /^\d+\.\d+\.\d+/);
});

test("the site never claims a signed repository without evidence", () => {
  const html = renderSiteHtml({
    version: "0.1.0",
    arch: "amd64",
    debFile: "buddy_0.1.0_amd64.deb",
    debSha256: "a".repeat(64),
    debSize: 1024,
    aptEnabled: false,
    canonicalUrl: "https://example.invalid/",
    sourceUrl: "https://example.invalid/source",
    releasesUrl: "https://example.invalid/releases",
  });
  assert.match(html, /APT repository not enabled/);
  assert.match(html, /buddy_0\.1\.0_amd64\.deb/);
  assert.match(html, /sudo apt install \.\/buddy_0\.1\.0_amd64\.deb/);
  assert.doesNotMatch(html, /signed-by=/);
  assert.doesNotMatch(html, /sudo apt install buddy</);
  assert.doesNotMatch(html, /\{\{/);
  const commands = [...html.matchAll(/<code class="command">([\s\S]*?)<\/code>/g)].map((match) => match[1]);
  assert.ok(commands.length > 0);
  for (const command of commands) {
    assert.doesNotMatch(command, /trusted=yes|allow-insecure=yes|--allow-unauthenticated|apt-key\s+add/);
  }
});

test("an enabled APT section is scoped to a keyring and HTTPS", () => {
  const options = {
    version: "0.1.0",
    arch: "amd64",
    debFile: "buddy_0.1.0_amd64.deb",
    debSha256: "b".repeat(64),
    debSize: 1024,
    aptEnabled: true,
    aptBaseUrl: "https://example.invalid/apt",
    keyFingerprint: "C".repeat(40),
    canonicalUrl: "https://example.invalid/",
    sourceUrl: "https://example.invalid/source",
    releasesUrl: "https://example.invalid/releases",
  };
  const html = renderSiteHtml(options);
  assert.match(html, /signed-by=\/etc\/apt\/keyrings\/buddy\.gpg/);
  assert.match(html, /sudo apt install buddy</);
  assert.match(html, /https:\/\/example\.invalid\/apt stable main/);
  assert.match(html, new RegExp("C{40}"));
  assert.doesNotMatch(html, /APT repository not enabled/);
  const commands = [...html.matchAll(/<code class="command">([\s\S]*?)<\/code>/g)].map((match) => match[1]);
  assert.ok(commands.some((command) => command.includes("sudo apt install buddy")));
  for (const command of commands) {
    assert.doesNotMatch(command, /trusted=yes|allow-insecure=yes|--allow-unauthenticated|apt-key\s+add/);
  }

  assert.throws(
    () => renderSiteHtml({ ...options, aptBaseUrl: "http://example.invalid/apt" }),
    /HTTPS/,
  );
  assert.throws(
    () => renderSiteHtml({ ...options, keyFingerprint: "not-a-fingerprint" }),
    /fingerprint/,
  );
});
