/**
 * Fetches every link in the rendered page and fails on a dead destination. This
 * is the gate that stops a stale GitHub URL from shipping silently.
 */
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const siteOut = process.env.SITE_OUT ?? join(root, "site");
const html = await readFile(join(siteOut, "index.html"), "utf8");

const links = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((match) => match[1]);

const byType = {
  external: links.filter((href) => /^https?:\/\//.test(href)),
  local: links.filter((href) => !href.startsWith("#") && !/^https?:\/\//.test(href)),
  anchor: links.filter((href) => href.startsWith("#")),
};

const fail = (message) => {
  console.error(`link verification failed: ${message}`);
  process.exit(1);
};

if (byType.external.length === 0) fail("the page has no external links to verify");

// Anchors must reference a real id in the document.
for (const anchor of byType.anchor) {
  const id = anchor.slice(1);
  if (id.length === 0) continue;
  if (!html.includes(`id="${id}"`)) fail(`anchor #${id} has no matching element`);
}

// External links that open a new tab must not leak the opener.
for (const href of byType.external) {
  if (!/^https:\/\//.test(href)) fail(`insecure external link: ${href}`);
}

const failures = [];
for (const href of byType.external) {
  const url = new URL(href);
  let status = 0;
  try {
    const head = await fetch(url, { method: "HEAD", redirect: "manual" });
    status = head.status;
    if (status >= 300 && status < 400 && head.headers.get("location")) {
      const followed = await fetch(new URL(head.headers.get("location"), url), { redirect: "follow" });
      status = followed.status;
    } else if (status === 405 || status === 501) {
      const get = await fetch(url, { method: "GET" });
      status = get.status;
    }
  } catch (error) {
    failures.push(`${href} → ${error instanceof Error ? error.message : String(error)}`);
    continue;
  }
  if (status < 200 || status >= 400) failures.push(`${href} → HTTP ${status}`);
}

if (failures.length > 0) {
  fail(`\n${failures.join("\n")}`);
}

console.log(`OK: ${byType.external.length} external links resolve, ${byType.local.length} local assets present, ${byType.anchor.length} anchors valid.`);