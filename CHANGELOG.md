# Changelog

All notable changes to BUDDY are recorded here. A change is only listed when the
implementation and its verification exist.

## 0.1.2 — 2026-12-14

- **Product site identity**: the page now uses the CARBONE design language — warm
  paper `#f7f3e8` with near-black ink, forest green as the structural accent and the
  bright mineral green as punctuation, square geometry with frank borders and offset
  hard shadows, Space Grotesk for display and Inter for reading. Light and dark
  themes are designed separately, not inverted.
- **Typography**: Space Grotesk and Inter are self-hosted (latin subset, woff2, OFL
  licence committed) so the page makes no third-party font requests.
- **Site verification**: `scripts/verify-site.mjs` now computes WCAG contrast for
  every CARBONE token pair in both themes (floor 4.5:1), checks document language,
  heading order and the presence of the identity tokens. New
  `scripts/verify-links.mjs` fetches every external link and fails on a dead
  destination; both run in `npm run site:build` and in CI.
- **Reproducible site metadata**: `sitemap.xml` lastmod comes from
  `SOURCE_DATE_EPOCH` (tag commit epoch), matching the Debian build.
- **Docs**: the decision log records the reversal of the earlier "independent of
  CHAD" brand statement.

## 0.1.1 — 2026-12-14

- **Product site**: the APT-enabled page now documents the direct `.deb` download,
  its SHA-256, the install command, and the fact that a local install does not
  configure the repository or receive automatic updates.
- **Packaging**: the `.deb` build is reproducible. The same tag now produces
  byte-identical packages (`SOURCE_DATE_EPOCH` is derived from the commit, and
  staged timestamps are normalized). Previously the changelog used the build date
  and archive timestamps varied, so re-running a release changed the checksums.
- **APT metadata**: the `Release` date is derived from `SOURCE_DATE_EPOCH`.
- **Verification**: added `scripts/verify-lifecycle.sh`, which installs one `.deb`
  into an isolated dpkg root, upgrades it to a newer one, and purges it
  (`npm run verify:lifecycle`). It is part of the PR CI.

## 0.1.0 — 2026-12-14

First installable release.

- **CLI** (`buddy --version | help | models | doctor | demo | run`) over the core
  provider contract, agent loop, tool registry and permission policy.
- **Debian package** `buddy 0.1.0` for Linux `amd64`: self-contained Node SEA
  binary (`Node.js` embedded — no `nodejs` dependency), man page, bash completion,
  copyright, changelog, and the Node/Ajv licence set. No maintainer scripts.
- **Signed APT repository** (`stable/main`) generated from the exact `.deb`, with
  `InRelease` and `Release.gpg` signed by a dedicated Ed25519 key and clients
  required to use a `signed-by=` scoped keyring.
- **Product site** rendered from the release metadata with install, update,
  removal, compatibility, troubleshooting, trust and support sections.
- **CI**: PR validation (typecheck, tests, package build and verification,
  ephemeral-key signed repository, site render, secret scan) with no deploy
  permissions; publication only from a `v<version>` tag or an explicit dispatch of
  an existing tag.