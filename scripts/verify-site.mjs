import { readFile, stat } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { readConsistentVersion, toDebianVersion } from "./lib/version.mjs";
import { contrastRatio } from "./lib/contrast.mjs";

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
if (/\bundefined\b/.test(html)) fail("undefined in rendered output");
if (/NaN/.test(html)) fail("NaN in rendered output");
if (!html.includes(`buddy ${version}`)) fail(`missing version ${version}`);
if (!html.includes("<title>")) fail("missing title");
if (!html.includes('name="description"')) fail("missing meta description");
if (!html.includes('rel="canonical"')) fail("missing canonical URL");
if (!html.includes('name="viewport"')) fail("missing viewport");
if (!html.includes('<html lang="en">')) fail("missing document language");

// CARBONE identity gates: tokens, typography and geometry must be present.
for (const required of [
  '--paper:', '--ink:', '--forest', '--mineral', '--accent:', '--accent-ink:',
  "font-family: var(--font-display)", "font-family: var(--font-body)",
  "--radius: 2px", "box-shadow: var(--shadow)",
]) {
  if (!html.includes(required)) fail(`missing CARBONE token or rule: ${required}`);
}
if (!html.includes('href="assets/fonts.css"')) fail("self-hosted fonts are not linked");
for (const asset of ["assets/fonts.css", "assets/fonts/inter-latin.woff2", "assets/fonts/space-grotesk-latin.woff2"]) {
  try {
    await stat(join(siteOut, asset));
  } catch {
    fail(`missing font asset: ${asset}`);
  }
}
if (/fonts\.googleapis|fonts\.gstatic/.test(html)) fail("page must not load third-party fonts");

// Contrast: parse both themes' tokens from the generated stylesheet.
const tokenBlocks = html.match(/:root\s*\{[\s\S]*?\}/g) ?? [];
const parseTokens = (block) =>
  Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
const themes = tokenBlocks.map(parseTokens);
if (themes.length < 2) fail("light and dark themes must both be defined");
const pairs = [
  ["ink on paper", "ink", "paper"],
  ["ink-soft on paper", "ink-soft", "paper"],
  ["muted on paper", "muted", "paper"],
  ["forest link on paper", "forest", "paper"],
  ["muted on panel", "muted", "panel"],
  ["accent ink on accent", "accent-ink", "accent"],
  ["muted on sunk panel", "muted", "panel-sunk"],
];
for (const theme of themes) {
  for (const [label, foreground, background] of pairs) {
    if (!theme[foreground] || !theme[background]) continue;
    const ratio = contrastRatio(theme[foreground], theme[background]);
    if (ratio < 4.5) fail(`contrast for ${label} is ${ratio.toFixed(2)}:1, below 4.5:1`);
  }
}

// Structure: exactly one h1 and no skipped heading levels.
const headings = [...html.matchAll(/<(h[1-6])\b/gi)].map(([, tag]) => tag.toLowerCase());
if (headings.filter((tag) => tag === "h1").length !== 1) fail("expected exactly one h1");
let previous = 1;
for (const tag of headings) {
  const level = Number(tag.slice(1));
  if (level > previous + 1) fail(`heading level jumps from h${previous} to h${level}`);
  previous = level;
}

for (const required of ["#install", "#updates", "#features", "#computer-control", "#compatibility", "#troubleshooting"]) {
  if (!html.includes(`id="${required.slice(1)}"`)) fail(`missing section ${required}`);
}

for (const required of ["Libre", "Demande", "Observation", "30 seconds", "/stop", "/resume", "Linux X11", "computer-actions.log"]) {
  if (!html.includes(required)) fail(`computer-control section is missing required content: ${required}`);
}

const commands = [...html.matchAll(/<code class="command">([\s\S]*?)<\/code>/g)].map((match) => match[1]);
if (commands.length === 0) fail("site has no copyable commands");
for (const command of commands) {
  if (/trusted=yes|allow-insecure=yes|--allow-unauthenticated|apt-key\s+add/.test(command)) {
    fail(`site command bypasses APT verification: ${command}`);
  }
}

const localLinks = [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
  .map((match) => match[1])
  .filter((href) => !href.startsWith("#") && !href.startsWith("https://") && !href.startsWith("mailto:"));
for (const href of localLinks) {
  if (href.startsWith("//")) fail(`protocol-relative link ${href} is not allowed`);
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