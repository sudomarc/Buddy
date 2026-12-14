import { readFile, stat } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { readConsistentVersion, toDebianVersion } from "./lib/version.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const siteOut = process.env.SITE_OUT ?? join(root, "site");
const version = await readConsistentVersion(root);
const html = await readFile(join(siteOut, "index.html"), "utf8");

const fail = (message) => {
  console.error(`site verification failed: ${message}`);
  process.exit(1);
};

if (html.includes("{{") || html.includes("}}")) fail("unresolved template placeholder");
if (/@[A-Z][A-Z_]+@/.test(html)) fail("unresolved @PLACEHOLDER@");
if (/\bundefined\b|\bNaN\b/.test(html)) fail("undefined or NaN in rendered output");
if (!html.includes(`buddy ${version}`)) fail(`missing version ${version}`);
if (!html.includes("<title>")) fail("missing title");
if (!html.includes('name="description"')) fail("missing meta description");
if (!html.includes('rel="canonical"')) fail("missing canonical URL");
if (!html.includes('name="viewport"')) fail("missing viewport");
const commands = [...html.matchAll(/<code class="command">([\s\S]*?)<\/code>/g)].map((match) => match[1]);
if (commands.length === 0) fail("site has no copyable commands");
for (const command of commands) {
  if (/trusted=yes|allow-insecure=yes|--allow-unauthenticated|apt-key\s+add/.test(command)) {
    fail(`site command bypasses APT verification: ${command}`);
  }
}

for (const required of ["#install", "#updates", "#features", "#compatibility", "#troubleshooting"]) {
  if (!html.includes(`id="${required.slice(1)}"`)) fail(`missing section ${required}`);
}

const localLinks = [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
  .map((match) => match[1])
  .filter((href) => !href.startsWith("#") && !href.startsWith("https://") && !href.startsWith("mailto:"));
for (const href of localLinks) {
  if (href.startsWith("/")) fail(`root-relative link ${href} cannot work on project Pages`);
  const target = normalize(join(siteOut, href));
  if (!target.startsWith(siteOut)) fail(`link escapes the site directory: ${href}`);
  try {
    await stat(target);
  } catch {
    fail(`local link does not resolve to a file: ${href}`);
  }
}

const debName = `buddy_${toDebianVersion(version)}_amd64.deb`;
const aptDir = join(siteOut, "apt");
const aptEnabled = await stat(join(aptDir, "dists", "stable", "InRelease")).then(
  () => true,
  () => false,
);
if (aptEnabled) {
  if (!html.includes("signed-by=/etc/apt/keyrings/buddy.gpg")) fail("APT page is missing a scoped keyring");
  if (!html.includes("sudo apt install buddy")) fail("APT page is missing the install command");
  for (const required of ["KEY.asc", "dists/stable/InRelease", "dists/stable/Release.gpg"]) {
    try {
      await stat(join(aptDir, required));
    } catch {
      fail(`APT repository is missing ${required}`);
    }
  }
} else {
  if (!html.includes("APT repository not enabled")) fail("unsigned build must state that APT is not enabled");
}

if (aptEnabled) {
  if (!html.includes("Direct package download")) fail("APT page is missing the direct .deb fallback");
  if (!html.includes("does not receive automatic updates")) fail("the fallback must explain that it receives no updates");
}

if (html.includes(debName)) {
  try {
    await stat(join(siteOut, "downloads", debName));
  } catch {
    fail(`download link points to missing ${debName}`);
  }
}

console.log(`OK: site for buddy ${version} is internally consistent (APT ${aptEnabled ? "enabled" : "not enabled"}).`);
