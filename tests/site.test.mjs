import test from "node:test";
import assert from "node:assert/strict";
import { renderSiteHtml } from "../scripts/lib/site.mjs";

const render = (overrides = {}) => renderSiteHtml({
  version: "0.6.2",
  arch: "amd64",
  debFile: "buddy_0.6.2_amd64.deb",
  debSha256: "a".repeat(64),
  debSize: 1024 * 1024,
  aptEnabled: false,
  canonicalUrl: "https://sudomarc.github.io/Buddy/",
  sourceUrl: "https://github.com/sudomarc/Buddy",
  releasesUrl: "https://github.com/sudomarc/Buddy/releases",
  ...overrides,
});

test("product site presents the new BUDDY identity and accessible theme control", () => {
  const html = render();
  assert.match(html, /Your AI\. Your Models\. Your Rules\./);
  assert.match(html, /id="theme-toggle"/);
  assert.match(html, /localStorage\.setItem\("buddy-theme", next\)/);
  assert.match(html, /:root\[data-theme="dark"\]/);
  assert.match(html, /:root\[data-theme="light"\]/);
  assert.match(html, /prefers-color-scheme:dark/);
});

test("product site keeps installation links tied to supplied package metadata", () => {
  const html = render();
  assert.match(html, /downloads\/buddy_0\.6\.2_amd64\.deb/);
  assert.match(html, /buddy_0\.6\.2_amd64\.deb/);
  assert.match(html, /a{64}/);
  assert.match(html, /APT repository not enabled/);
  assert.doesNotMatch(html, /trusted=yes|allow-insecure=yes|apt-key\s+add/);
});

test("product site describes the current credential boundary accurately", () => {
  const html = render();
  assert.match(html, /Secret Service/);
  assert.match(html, /secret-tool/);
  assert.doesNotMatch(html, /owner-only file/);
  assert.match(html, /desktop application/);
});
