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
| Product site identity | CARBONE design language (see `docs/DECISIONS.md`) |
| Homepage | https://github.com/sudomarc/Buddy |
| Maintainer | `marco_ <177128114+sudomarc@users.noreply.github.com>` |
| Licence | MIT |
| Built architecture | `amd64` (Linux x64) |
| Intended site | https://sudomarc.github.io/Buddy |
| Site status | LIVE (GitHub Pages, source "GitHub Actions") |
| Intended APT URL | https://sudomarc.github.io/Buddy/apt |
| APT repository status | LIVE and signed (`stable/main`, `amd64`) |
| APT suite / component | `stable` / `main` |
| Keyring path | `/etc/apt/keyrings/buddy.gpg` |
| APT signing key | Ed25519, UID `BUDDY Archive <177128114+sudomarc@users.noreply.github.com>` |
| Signing key fingerprint | `2C4C835729902B14745540D4615EB88727D1710D` |
| Published public key | `packaging/apt/buddy-archive-key.asc` (committed; public only) |
| Private key location | `~/.config/buddy-release/` (offline, mode `0700`) and the protected `APT_SIGNING_KEY` secret |

The product site and signed APT repository are live. GitHub Releases and the
published APT index are the sources of truth for the current release and candidate
version; this document intentionally does not duplicate a version number that
would become stale after publication. A local build without `APT_ENABLED=1`
renders the APT-disabled page, which is only a validation artifact and is never
deployed.

## Versioning

The root `package.json` version is canonical. Every package manifest under
`packages/*` and its corresponding entry in `package-lock.json` must carry the
same version. The build rejects workspace-manifest drift. Tags must be
`v<version>`; the release workflow runs `node scripts/check-release-tag.mjs`
before building.

SemVer prereleases are converted to Debian versions by
`scripts/lib/version.mjs`. Only the first hyphen becomes `~` and later prerelease
hyphens become dots:

| SemVer | Debian |
|---|---|
| `0.1.1` | `0.1.1` |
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
npm run verify:lifecycle  # install, upgrade, and purge in an isolated dpkg root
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

The build is reproducible: re-running the release for the same tag produces a
byte-identical `.deb`, because `SOURCE_DATE_EPOCH` is derived from the tagged
commit and every staged file is stamped with it. The APT `Release` file uses the
same timestamp, so the published pool and indexes are stable across re-runs.

## Signed APT repository

### The release key

A dedicated Ed25519 signing key was created for this repository:

- UID: `BUDDY Archive <177128114+sudomarc@users.noreply.github.com>`
- Fingerprint: `2C4C835729902B14745540D4615EB88727D1710D`
- Expires: 2028-12-13
- Offline copy: `~/.config/buddy-release/` (mode `0700`), containing
  `buddy-archive-private.asc` (passphrase-protected export), `passphrase`,
  `fingerprint`, and the GPG home
- Public copy committed to the repository: `packaging/apt/buddy-archive-key.asc`

The private key and its passphrase must never enter Git history, an issue, a
release asset, or a chat message. Only the public key belongs in the repository.

### Registering the secrets

Use GitHub Actions secrets, not files in the repository:

```bash
gh secret set APT_SIGNING_KEY --repo sudomarc/Buddy \
  < ~/.config/buddy-release/buddy-archive-private.asc
gh secret set APT_SIGNING_KEY_ID --repo sudomarc/Buddy \
  <<<"2C4C835729902B14745540D4615EB88727D1710D"
gh secret set APT_SIGNING_KEY_PASSPHRASE --repo sudomarc/Buddy \
  < ~/.config/buddy-release/passphrase
```

Configure them in the protected `github-pages` environment so that pull-request
workflows cannot read them.

| Secret | Required | Purpose |
|---|---|---|
| `APT_SIGNING_KEY` | yes | ASCII-armored private signing key |
| `APT_SIGNING_KEY_ID` | yes | Full uppercase fingerprint of that key |
| `APT_SIGNING_KEY_PASSPHRASE` | yes (this key has one) | Passed to `gpg` through a mode-0600 temporary file |

The build-and-publish job uses the protected `github-pages` environment
for signing secrets and has `contents: write` plus `pages: write`. It uploads
the finished site as the `github-pages` artifact and creates or updates the
GitHub Release. A separate deployment job waits for that job to finish, then
uses `actions: read`, `pages: write`, and `id-token: write` to deploy the
artifact. Keeping upload and deployment in separate jobs avoids the intermittent
artifact-index visibility race in GitHub Actions. The workflow additionally
refuses to publish when the imported key does not match the committed
`packaging/apt/buddy-archive-key.asc`, and `scripts/build-apt-repo.sh` refuses to
sign when `APT_EXPECTED_FINGERPRINT` does not match the key in use.

### Generating a replacement key

```bash
gpg --quick-generate-key "BUDDY Archive <you@example.invalid>" ed25519 sign 2y
gpg --armor --export-secret-keys <FINGERPRINT> > buddy-archive-private.asc
gpg --armor --export <FINGERPRINT> > buddy-archive-public.asc
```

Keep the private key and passphrase in a protected secret store and in an offline
copy. Never commit them or upload them as workflow artifacts.

### Building a repository locally

```bash
APT_DIR=build/apt \
APT_SIGNING_KEY_ID=2C4C835729902B14745540D4615EB88727D1710D \
APT_SIGNING_KEY_PASSPHRASE="$(cat ~/.config/buddy-release/passphrase)" \
APT_EXPECTED_FINGERPRINT=2C4C835729902B14745540D4615EB88727D1710D \
  bash scripts/build-apt-repo.sh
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

### Normal release: merge a version bump into main

The normal release path is a version-bump pull request. Do not create the tag by
hand for an ordinary release.

1. Update the root `package.json`, all eight `packages/*/package.json` manifests,
   and the matching root/workspace versions in `package-lock.json`.
2. Open a PR targeting `main`. PR CI validates typecheck, tests, the Debian
   package, package metadata, isolated install/upgrade/purge, signed APT generation,
   and the product site. PR jobs do not have release signing secrets or deployment
   permissions.
3. When the version-bump PR is merged, `.github/workflows/release.yml` compares
   the canonical version with the previous main commit. If it changed, it checks
   workspace consistency, creates an annotated `v<version>` tag at the merge
   commit, and continues the release in that same workflow run.
4. The publish job builds and verifies the `.deb`, imports the protected signing
   key, generates and validates the signed APT repository, renders the site,
   validates the repository with an isolated APT client, uploads the Pages
   artifact, and creates or updates the GitHub release with the package and checksums.
5. A dependent deployment job deploys the uploaded Pages artifact after the
   publish job has completed.

The tag is created using the workflow's `GITHUB_TOKEN`. GitHub does not start a
second push-triggered workflow for that token-created tag; the current workflow
run explicitly checks out the new tag and performs the publish job itself.

If the canonical version did **not** change since the previous main commit, the
workflow auto-bumps the patch version itself: it commits
`release: bump version to X.Y.Z`, tags that bump commit, and pushes main plus
the tag before publishing. Every merge to main therefore produces a release.
This is exactly how a tag can end up pointing at a bump commit that predates
later merges — the v0.7.12 tag was created before the local-AI and
autonomy/analyze merges, so that published package did not contain those
commands. To keep the published package honest, `scripts/verify-package.sh`
runs `scripts/verify-announced-commands.mjs` against the extracted binary and
fails the release if `buddy analyze`, `buddy local-ai status` or the exact
version are missing from the shipped CLI.

### Manual recovery or rebuild

The release workflow also supports these recovery paths:

- Push an annotated `v<version>` tag that matches the canonical version. The tag
  must point to the intended release commit.
- Use **Actions → Release → Run workflow** with the existing tag as the `tag`
  input to rebuild and republish an already tagged version.
- For an automated recovery through the normal PR flow, merge a workflow repair
  whose squash-commit subject contains `[republish-release]`. The workflow only
  accepts this marker when the canonical version is unchanged, the matching
  immutable tag already exists, and that tag points to an ancestor of the recovery
  commit. This republishes the existing tag without moving it.

A pre-existing tag is never moved or overwritten. When a main-branch version bump
finds that its tag already exists, the workflow continues only if that tag resolves
to the exact same commit; otherwise it fails closed.

Before the first release:

1. Enable Pages for the repository with **Source: GitHub Actions**.
2. Create the `github-pages` environment and add the three signing secrets to it.
3. Confirm `gh secret list --repo sudomarc/Buddy --env github-pages` shows them.

The workflow must fail rather than publish unsigned metadata when signing secrets
are missing or do not match the committed public key.

Pull requests only run `.github/workflows/ci.yml`. They build and validate packages
and the site with an ephemeral key, upload review artifacts, and have no Pages or
release permissions. They never use `pull_request_target`.

## Direct `.deb` fallback

When no repository is published, users can install the exact release file:

```bash
sha256sum buddy_<version>_amd64.deb
sudo apt install ./buddy_<version>_amd64.deb
buddy --version
buddy analyze
buddy local-ai status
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

The release key was validated locally end to end (import → sign → verify against
the published public key only), and `v0.1.1` was published and re-checked afterwards.
Verified after publishing:

- the site is live and renders the 0.1.3 release with the APT instructions;
- `InRelease` and `Release.gpg` verify against the published public key over HTTPS;
- a clean APT client with only the scoped keyring resolves candidate `0.1.3` and downloads the package;
- the `.deb` fetched through APT and the `.deb` attached to the GitHub release both match the published checksums;
- install → upgrade → purge was executed in an isolated `fakeroot` dpkg root from 0.1.1 to 0.1.3 inside the release workflow.

Still not verified here:

- a real root `sudo apt install buddy` / `apt upgrade` on a live machine (the isolated root uses `--force-depends` because it has no base system; real dependency resolution is covered by `apt-get --simulate`);
- arm64 package (not built);
- clean Debian 12 / Ubuntu 22.04 installs — only Debian 13 (trixie) amd64 was used as the build and smoke-test host;
- rollback to an earlier version from the public pool, which no longer contains the previous `.deb` once a newer release replaces it (rebuild the old tag instead);
- automatic key rotation (documented, not implemented).
