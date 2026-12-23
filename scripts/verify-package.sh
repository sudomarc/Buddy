#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
export LANG=C

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ $# -ge 1 ]]; then
  DEB="$1"
else
  DEB="$(find dist -maxdepth 1 -name 'buddy_*.deb' -print | sort | tail -1)"
fi

if [[ -z "${DEB:-}" || ! -f "$DEB" ]]; then
  echo "No .deb found. Run 'npm run package:deb' first." >&2
  exit 1
fi

echo "Verifying $DEB"
PACKAGE="$(dpkg-deb --field "$DEB" Package)"
VERSION="$(dpkg-deb --field "$DEB" Version)"
ARCH="$(dpkg-deb --field "$DEB" Architecture)"
DEPENDS="$(dpkg-deb --field "$DEB" Depends)"

[[ "$PACKAGE" == "buddy" ]] || { echo "unexpected package name: $PACKAGE" >&2; exit 1; }
[[ "$ARCH" =~ ^(amd64|arm64)$ ]] || { echo "unexpected architecture: $ARCH" >&2; exit 1; }
if grep -qi 'nodejs' <<<"$DEPENDS"; then
  echo "package must not depend on nodejs (binary is self-contained): $DEPENDS" >&2
  exit 1
fi
grep -q 'libc6' <<<"$DEPENDS" || { echo "missing libc6 dependency: $DEPENDS" >&2; exit 1; }
grep -Eq '(^|, )libsecret-tools(,|$)' <<<"$DEPENDS" || { echo "missing libsecret-tools dependency: $DEPENDS" >&2; exit 1; }

CONTENTS="$(dpkg-deb --contents "$DEB")"
grep -q './usr/bin/buddy$' <<<"$CONTENTS" || { echo "missing /usr/bin/buddy" >&2; exit 1; }
grep -q './usr/share/doc/buddy/copyright$' <<<"$CONTENTS" || { echo "missing copyright" >&2; exit 1; }
grep -q './usr/share/doc/buddy/runtime-info.txt$' <<<"$CONTENTS" || { echo "missing runtime info" >&2; exit 1; }
for licence in node-LICENSE ajv-LICENSE ajv-formats-LICENSE fast-deep-equal-LICENSE fast-uri-LICENSE json-schema-traverse-LICENSE require-from-string-LICENSE; do
  grep -q "./usr/share/doc/buddy/licenses/$licence$" <<<"$CONTENTS" || { echo "missing licence file: $licence" >&2; exit 1; }
done
grep -q './usr/share/man/man1/buddy.1.gz$' <<<"$CONTENTS" || { echo "missing man page" >&2; exit 1; }
grep -q './usr/share/bash-completion/completions/buddy$' <<<"$CONTENTS" || { echo "missing completion" >&2; exit 1; }
if grep -Eq '(^|/)(src|packages|node_modules)/|\.(ts|map|tsbuildinfo)$' <<<"$CONTENTS"; then
  echo "package contains development or source files" >&2
  exit 1
fi
if ! grep -q 'root/root' <<<"$CONTENTS"; then
  echo "package files are not owned by root/root" >&2
  exit 1
fi

CONTROL_FILES="$(dpkg-deb --ctrl-tarfile "$DEB" | tar -tf - | sort)"
if grep -Eq '(^|/)(preinst|postinst|prerm|postrm)$' <<<"$CONTROL_FILES"; then
  echo "package unexpectedly contains maintainer scripts" >&2
  exit 1
fi

dpkg --compare-versions "$VERSION" ge "0" || { echo "invalid Debian version: $VERSION" >&2; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
dpkg-deb --extract "$DEB" "$TMP"

if command -v readelf >/dev/null; then
  MACHINE="$(readelf -h "$TMP/usr/bin/buddy" | awk -F: '/Machine:/ {gsub(/^ +/, "", $2); print $2}')"
  case "$ARCH" in
    amd64) [[ "$MACHINE" == "Advanced Micro Devices X86-64" ]] || { echo "ELF machine '$MACHINE' does not match amd64" >&2; exit 1; } ;;
    arm64) [[ "$MACHINE" == "AArch64" ]] || { echo "ELF machine '$MACHINE' does not match arm64" >&2; exit 1; } ;;
  esac
fi

# Dependencies and metadata must be acceptable to the running dpkg without
# touching the installed system.
dpkg --dry-run --log=/dev/null -i "$DEB" >/dev/null
if command -v apt-get >/dev/null; then
  apt-get --simulate install -y --allow-downgrades "$(readlink -f "$DEB")" >/dev/null
fi

BUILT_VERSION="$("$TMP/usr/bin/buddy" --version)"
[[ "$BUILT_VERSION" == "buddy $VERSION" ]] || {
  echo "extracted binary reports '$BUILT_VERSION', expected 'buddy $VERSION'" >&2
  exit 1
}

# Truth guard: the packaged binary must contain the commands the release
# announces (analyze, local-ai status). v0.7.12 shipped without them because
# its tag predated those merges; this check makes that failure loud.
node "$ROOT/scripts/verify-announced-commands.mjs" "$TMP/usr/bin/buddy" --expect-version "$VERSION"

"$TMP/usr/bin/buddy" --help >/dev/null
"$TMP/usr/bin/buddy" doctor --json > "$TMP/doctor.json"
node -e 'const r=require(process.argv[1]); if (r.ok!==true) process.exit(1);' "$TMP/doctor.json"
DEMO_OUTPUT="$("$TMP/usr/bin/buddy" demo)"
grep -q 'agent step' <<<"$DEMO_OUTPUT"
grep -q 'Degraded retry completed without the image' <<<"$DEMO_OUTPUT"

gzip -dc "$TMP/usr/share/man/man1/buddy.1.gz" | grep -q '^\.TH BUDDY'

echo "OK: buddy $VERSION ($ARCH) installs a working self-contained CLI."
