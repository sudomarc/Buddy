# Releasing BUDDY

This document describes how the BUDDY CLI is built, validated, and published as a
Debian package and, when a signing key is configured, a signed APT repository plus a
static product site.

## Current release facts

| Item | Value |
|---|---|
| Display name | BUDDY |
| Debian package | `buddy` |
| Installed command | `/usr/bin/buddy` |
| Canonical version | `package.json` at the repository root |
| Homepage | https://github.com/sudomarc/Buddy |
| Maintainer | `marco_ <177128114+sudomarc@users.noreply.github.com>` |
| Licence | MIT |
| Built architecture | `amd64` (Linux x64) |
| Intended site | https://sudomarc.github.io/Buddy |
| Intended APT URL | https://sudomarc.github.io/Buddy/apt |
| APT suite / component | `stable` / `main` |
| Keyring path | `/etc/apt/keyrings/buddy.gpg` |

No production signing key, Pages deployment, or public APT repository is configured
in this repository yet. A local build therefore renders a site that explicitly says
APT setup is not enabled, and only offers the verified direct `.deb`.

## Versioning

The root `package.json` version is canonical. `packages/core`, `packages/cli`, and
`packages/computer-x11` must carry the same version; the build rejects drift. Tags
must be `v<version>` and the release workflow runs
`node scripts/check-release-tag.mjs` before building.

SemVer prereleases are converted to Debian versions by
`scripts/lib/version.mjs`. Only the first hyphen becomes `~` and later prerelease
hyphens become dots:

| SemVer | Debian |
|---|---|
| `0.1.0` | `0.1.0` |
| `0.2.0-dev` | `0.2.0~dev` |
| `0.2.0-dev-1` | `0.2.0~dev.1` |

`0.2.0~dev` sorts before `0.2.0`; this is checked with `dpkg --compare-versions`.

## Build locally

Requirements: Linux x64, Node.js 22, npm 10, and the packaging tools
`dpkg-deb`, `dpkg-scanpackages`, `apt-ftparchive`, `gpg`, `gzip`, and `fakeroot`.

```bash
npm ci
npm run typecheck
npm test
npm run package:deb       # self-contained binary + dist/buddy_<version>_amd64.deb
npm run verify:package
npm run verify:apt        # ephemeral signing key; does not touch the system
npm run site:build        # renders site/ and verifies it
```

`npm run package:deb` builds the CLI with esbuild, injects it into a copy of the
Node 22 runtime with Node SEA/postject, smoke-tests `buddy --version`, and records
the SHA-256 in `build/binary.json`. The package embeds Node; it must not depend on a
system `nodejs` package. This is why Debian 13's Node 20 does not block installation.

The package installs:

- `/usr/bin/buddy`
- `/usr/share/doc/buddy/copyright`
- `/usr/share/doc/buddy/changelog.Debian.gz`
- `/usr/share/doc/buddy/runtime-info.txt`
- `/usr/share/doc/buddy/licenses/` (Node.js and bundled dependency licences)
- `/usr/share/man/man1/buddy.1.gz`
- `/usr/share/bash-completion/completions/buddy`

There are no maintainer scripts and no local configuration or user data.

## Signed APT repository

Generate a dedicated signing key outside this repository, for example:

```bash
gpg --quick-generate-key "BUDDY Archive <you@example.invalid>" ed25519 sign 2y
gpg --armor --export-secret-keys <FINGERPRINT> > buddy-archive-private.asc
gpg --armor --export <FINGERPRINT> > buddy-archive-public.asc
```

Keep the private key and passphrase in a protected secret store. Never commit them
or upload them as workflow artifacts.

The release workflow expects these protected secrets:

| Secret | Required | Purpose |
|---|---|---|
| `APT_SIGNING_KEY` | yes | ASCII-armored private signing key |
| `APT_SIGNING_KEY_ID` | yes | Full uppercase fingerprint of that key |
| `APT_SIGNING_KEY_PASSPHRASE` | only if the key has one | Passed to `gpg` via a mode-0600 temporary file |

Configure them in a protected GitHub environment, not as broadly readable
repository secrets. The release job uses the `github-pages` environment and
minimal permissions (`contents: write`, `pages: write`, `id-token: write`).

Build a repository locally with an existing key:

```bash
APT_DIR=build/apt APT_SIGNING_KEY_ID=<FINGERPRINT> bash scripts/build-apt-repo.sh
APT_ENABLED=1 APT_DIR=build/apt SITE_OUT=site node scripts/render-site.mjs
node scripts/verify-site.mjs
```

The script writes `pool/main/b/buddy/`, per-architecture `Packages`/`Packages.gz`,
a `Release` file with accurate hashes, both `InRelease` and `Release.gpg`, and
`KEY.asc` plus `KEY.fingerprint`. It then verifies both signatures against a
throwaway keyring that trusts only `KEY.asc`. The `Release` file must not hash
itself.

`scripts/verify-apt-repo.sh` generates an ephemeral key, builds the repository,
configures an isolated APT root with `signed-by=`, runs `apt-get update`, checks
`apt-cache policy buddy`, downloads the package, and finally confirms that APT
rejects tampered metadata.

## Publishing

Pushing a tag that matches the canonical version starts `.github/workflows/release.yml`:

```bash
git tag v0.1.0
git push origin v0.1.0
```

The workflow:

1. checks out the tag and validates the version;
2. builds and verifies the `.deb`;
3. imports the protected release key and builds the signed repository;
4. renders the site from the same artifacts and verifies every local link;
5. validates the repository with an isolated APT root;
6. deploys `site/` to GitHub Pages;
7. creates or updates the GitHub release with the `.deb` and checksums.

Before the first tag, enable Pages for the repository with **Source: GitHub Actions**
and confirm the protected environment/secrets exist. The workflow must fail rather
than publish unsigned metadata when signing secrets are missing.

Pull requests only run `.github/workflows/ci.yml`. They build and validate packages
and the site with an ephemeral key, upload review artifacts, and have no Pages or
release permissions. They never use `pull_request_target`.

## Direct `.deb` fallback

When no repository is published, users can install the exact release file:

```bash
sha256sum buddy_0.1.0_amd64.deb
sudo apt install ./buddy_0.1.0_amd64.deb
buddy --version
```

A local `.deb` install does not configure APT and does not receive automatic
updates. The site renders this fallback only when the package file exists in
`dist/`; it never invents a download link.

## Rollback

- Keep at least the previous known-good tag, GitHub release, and `.deb` files.
- The APT pool may retain older versions; do not delete them during a rollback.
- Re-run the release workflow for the previous tag with **Run workflow** and the
  `tag` input. It rebuilds and redeploys the same signed layout.
- If the site is broken but packages are valid, redeploy the previous tag. Do not
  publish hand-edited indexes.
- If a signing key is compromised, publish a rotation notice, revoke the old key,
  replace the keyring on clients, and rebuild the repository with the new key.

## Verification limits

This repository has not published a release yet. The following remain unverified
until the release workflow runs against real Pages and a real protected signing key:

- GitHub Pages deployment and public URL;
- public APT repository availability and signature;
- `sudo apt install buddy` from the public repository;
- upgrade from a previously published version;
- arm64 package;
- clean-container installs on Debian 12 and Ubuntu 22.04/24.04.

Local verification covers the generated package, extracted binary, `dpkg`/APT
simulation on the build host, an ephemeral signed repository, tamper rejection, and
the rendered site.
