import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readConsistentVersion, toDebianVersion } from "./lib/version.mjs";
import { renderSiteHtml } from "./lib/site.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const siteOut = process.env.SITE_OUT ?? join(root, "site");
const siteUrl = (process.env.SITE_URL ?? "https://sudomarc.github.io/Buddy").replace(/\/$/, "");
const aptEnabledRequested = process.env.APT_ENABLED === "1";
const aptSourceDir = process.env.APT_DIR ?? join(root, "build", "apt");

if (siteOut === "/" || siteOut === root || siteOut === join(root, "..")) {
  throw new Error(`Refusing to render the site into '${siteOut}'.`);
}

const version = await readConsistentVersion(root);

let binary;
try {
  binary = JSON.parse(await readFile(join(root, "build", "binary.json"), "utf8"));
} catch {
  throw new Error("build/binary.json is missing; run 'npm run build:binary' first.");
}
if (binary.version !== version) {
  throw new Error(`Binary version ${binary.version} does not match source version ${version}.`);
}
if (binary.arch !== "amd64" && binary.arch !== "arm64") {
  throw new Error(`Unexpected binary architecture '${binary.arch}'.`);
}

const debName = `buddy_${toDebianVersion(version)}_${binary.arch}.deb`;
const debPath = join(root, "dist", debName);
let debSha256;
let debSize;
let debFile;
if (existsSync(debPath)) {
  const bytes = await readFile(debPath);
  debSha256 = createHash("sha256").update(bytes).digest("hex");
  debSize = bytes.length;
  debFile = debName;
}

let aptEnabled = false;
let keyFingerprint;
let aptBaseUrl;
if (aptEnabledRequested) {
  const fingerprintPath = join(aptSourceDir, "KEY.fingerprint");
  if (!existsSync(join(aptSourceDir, "dists", "stable", "InRelease")) || !existsSync(join(aptSourceDir, "KEY.asc")) || !existsSync(fingerprintPath)) {
    throw new Error(`APT_ENABLED=1 but ${aptSourceDir} is not a complete signed repository.`);
  }
  keyFingerprint = (await readFile(fingerprintPath, "utf8")).trim();
  if (!/^[0-9A-F]{40,64}$/.test(keyFingerprint)) {
    throw new Error("KEY.fingerprint does not contain a full uppercase fingerprint.");
  }
  aptBaseUrl = `${siteUrl}/apt`;
  aptEnabled = true;
}

await rm(siteOut, { recursive: true, force: true });
await mkdir(join(siteOut, "downloads"), { recursive: true });

if (debFile !== undefined) {
  await cp(debPath, join(siteOut, "downloads", debFile));
}
if (aptEnabled) {
  await cp(aptSourceDir, join(siteOut, "apt"), { recursive: true });
}

const html = renderSiteHtml({
  version,
  arch: binary.arch,
  debFile,
  debSha256,
  debSize,
  aptEnabled,
  aptBaseUrl,
  keyFingerprint,
  canonicalUrl: `${siteUrl}/`,
  sourceUrl: "https://github.com/sudomarc/Buddy",
  releasesUrl: "https://github.com/sudomarc/Buddy/releases",
});
await writeFile(join(siteOut, "index.html"), html);

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="BUDDY">
  <rect width="64" height="64" rx="15" fill="#0f1419"/>
  <path d="M18 20h14a9 9 0 0 1 0 18H18zm0 18h16a8 8 0 0 1 0 16H18z" fill="#7ee0b8"/>
  <circle cx="46" cy="26" r="4" fill="#f4cc83"/>
</svg>
`;
await writeFile(join(siteOut, "favicon.svg"), favicon);
await writeFile(join(siteOut, ".nojekyll"), "");

const lastmod = new Date(Number(process.env.SOURCE_DATE_EPOCH ?? 0) * 1000 || Date.now()).toISOString().slice(0, 10);
await writeFile(join(siteOut, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${siteUrl}/</loc><lastmod>${lastmod}</lastmod></url>
</urlset>
`);
await writeFile(join(siteOut, "robots.txt"), `User-agent: *
Allow: /
Sitemap: ${siteUrl}/sitemap.xml
`);

console.log(`Rendered ${join(siteOut, "index.html")} for buddy ${version} (${binary.arch})`);
console.log(`APT repository: ${aptEnabled ? `enabled (${keyFingerprint})` : "not enabled"}`);
console.log(`Package download: ${debFile ?? "not available"}`);
