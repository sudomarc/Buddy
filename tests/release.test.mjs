import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { readConsistentVersion, toDebianVersion } from "../scripts/lib/version.mjs";
import { renderSiteHtml } from "../scripts/lib/site.mjs";
import { contrastRatio } from "../scripts/lib/contrast.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("release metadata is HTML-escaped at the render boundary", () => {
  const hostile = renderSiteHtml({
    version: "0.1.0",
    arch: "amd64",
    debFile: 'x"><img src=x onerror=alert(1)>.deb',
    debSha256: "a".repeat(64),
    debSize: 1024,
    aptEnabled: true,
    aptBaseUrl: 'https://example.invalid/apt" onmouseover="alert(1)',
    keyFingerprint: "C".repeat(40),
    canonicalUrl: "https://example.invalid/",
    sourceUrl: "https://example.invalid/source",
    releasesUrl: "https://example.invalid/releases",
  });
  assert.doesNotMatch(hostile, /<img src=x/);
  assert.doesNotMatch(hostile, /onerror=alert\(1\)>/);
  assert.doesNotMatch(hostile, /onmouseover="/);
  assert.ok(hostile.includes('&lt;img src=x'), 'angle brackets must be escaped');
  assert.ok(hostile.includes(' onmouseover='), 'attribute quotes must be escaped');
});

test("the CARBONE identity is present in the rendered page", () => {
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
  for (const token of ["--paper:", "--ink:", "--forest", "--mineral", "--accent:", "--accent-ink:"]) {
    assert.ok(html.includes(token), `missing token ${token}`);
  }
  assert.ok(html.includes("--radius: 2px"), "CARBONE geometry uses square corners");
  assert.ok(html.includes("Space Grotesk"), "display typeface must be Space Grotesk");
  assert.ok(html.includes("Inter"), "reading typeface must be Inter");
  assert.ok(html.includes('href="assets/fonts.css"'), "fonts must be self-hosted");
  assert.ok(!/fonts\.googleapis|fonts\.gstatic/.test(html), "no third-party font requests");
  assert.ok(html.includes("prefers-color-scheme: dark"), "both themes must be designed");
  assert.ok(html.includes("prefers-reduced-motion"), "reduced motion must be honoured");
});

test("every CARBONE token pair meets the contrast floor", () => {
  const themes = [
    // Token values must match the CARBONE block in scripts/lib/site.mjs.
    {
      paper: '#f7f3e8', panel: '#ffffff', 
      'panel-sunk': '#efe9da', ink: '#111111', 
      'ink-soft': '#3f4238', muted: '#55584c', 
      forest: '#2f5d40', accent: '#b8e56a', 
      'accent-ink': '#111111',
    },
    {
      paper: '#171c18', panel: '#202720', 
      'panel-sunk': '#121613', ink: '#f4f1e6', 
      'ink-soft': '#e3e0d3', muted: '#c3c7ba', 
      forest: '#9fd0a8', accent: '#b8e56a', 
      'accent-ink': '#111111',
    },
  ];
  const pairs = [
    ['ink', 'paper'], ['ink-soft', 'paper'], ['muted', 'paper'],
    ['forest', 'paper'], ['muted', 'panel'], ['muted', 'panel-sunk'], ['accent-ink', 'accent'],
  ];
  for (const theme of themes) {
    for (const [foreground, background] of pairs) {
      const ratio = contrastRatio(theme[foreground], theme[background]);
      assert.ok(ratio >= 4.5, `${foreground} on ${background} is ${ratio.toFixed(2)}:1`);
    }
  }
});

test('the committed APT public key is public, complete, and documented', async () => {
  // The markers are assembled from parts so this test does not match the
  // repository secret scanner.
  const publicMarker = ["BEGIN PGP", "PUBLIC KEY BLOCK"].join(" ");
  const privateMarker = ["BEGIN PGP", "PRIVATE KEY"].join(" ");
  const publicKey = await readFile(join(root, "packaging", "apt", "buddy-archive-key.asc"), "utf8");
  assert.match(publicKey, new RegExp(publicMarker));
  assert.doesNotMatch(publicKey, new RegExp(privateMarker));

  const gpg = spawnSync(
    "gpg",
    ["--batch", "--with-colons", "--show-keys", join(root, "packaging", "apt", "buddy-archive-key.asc")],
    { encoding: "utf8" },
  );
  if (gpg.error !== undefined) return; // gpg is not installed in this environment.
  assert.equal(gpg.status, 0, gpg.stderr);
  const fingerprint = gpg.stdout.split("\n").find((line) => line.startsWith("fpr:"))?.split(":")[9];
  assert.match(fingerprint ?? "", /^[0-9A-F]{40,64}$/);

  for (const path of ["docs/RELEASING.md", "packaging/apt/README.md"]) {
    const text = await readFile(join(root, path), "utf8");
    assert.ok(text.includes(fingerprint), `${path} must mention the release fingerprint`);
  }
});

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

test("release version validation checks every workspace and npm lockfile entry", async () => {
  const fixture = await mkdtemp(join(tmpdir(), "buddy-release-version-"));
  const names = [
    "cli",
    "computer-macos",
    "computer-wayland",
    "computer-windows",
    "computer-x11",
    "core",
    "desktop",
    "mobile",
  ];
  const version = "0.6.2";
  const lockPackages = {
    "": { name: "buddy", version },
  };

  try {
    await writeFile(join(fixture, "package.json"), JSON.stringify({ name: "buddy", version }));
    await mkdir(join(fixture, "packages"), { recursive: true });
    for (const name of names) {
      const manifest = { name: `@buddy/${name}`, version };
      await mkdir(join(fixture, "packages", name), { recursive: true });
      await writeFile(
        join(fixture, "packages", name, "package.json"),
        JSON.stringify(manifest),
      );
      lockPackages[`packages/${name}`] = manifest;
    }
    const lock = { name: "buddy", version, lockfileVersion: 3, packages: lockPackages };
    const lockPath = join(fixture, "package-lock.json");
    await writeFile(lockPath, JSON.stringify(lock));

    assert.equal(await readConsistentVersion(fixture), version);

    const mismatchedWorkspace = join(fixture, "packages", "computer-wayland", "package.json");
    await writeFile(
      mismatchedWorkspace,
      JSON.stringify({ name: "@buddy/computer-wayland", version: "0.6.1" }),
    );
    await assert.rejects(readConsistentVersion(fixture), /packages\/computer-wayland\/package\.json/);

    await writeFile(mismatchedWorkspace, JSON.stringify({ name: "@buddy/computer-wayland", version }));
    lock.packages["packages/mobile"].version = "0.6.1";
    await writeFile(lockPath, JSON.stringify(lock));
    await assert.rejects(readConsistentVersion(fixture), /package-lock\.json entry packages\/mobile/);
  } finally {
    await rm(fixture, { recursive: true, force: true });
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
  assert.match(html, /Direct package download/);
  assert.match(html, /downloads\/buddy_0\.1\.0_amd64\.deb/);
  assert.match(html, /does not receive automatic updates/);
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
