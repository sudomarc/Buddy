#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
export LANG=C

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

for command in gpg dpkg-scanpackages apt-ftparchive apt-get apt-cache; do
  command -v "$command" >/dev/null || { echo "missing required command: $command" >&2; exit 1; }
done

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

shopt -s nullglob
DEB=""
for candidate in dist/buddy_*.deb; do
  if [[ -z "$DEB" ]] || dpkg --compare-versions \
      "$(dpkg-deb --field "$candidate" Version)" gt \
      "$(dpkg-deb --field "$DEB" Version)"; then
    DEB="$candidate"
  fi
done
[[ -n "$DEB" && -f "$DEB" ]] || { echo "no buddy .deb in dist" >&2; exit 1; }

export GNUPGHOME="$TMP/gnupg"
mkdir -m 700 "$GNUPGHOME"
gpg --batch --passphrase '' --quick-generate-key "Buddy Test <test@buddy.invalid>" ed25519 sign 1d >/dev/null 2>&1
KEY_ID="$(gpg --batch --with-colons --list-secret-keys | awk -F: '/^fpr:/ {print $10; exit}')"
[[ -n "$KEY_ID" ]] || { echo "failed to create test key" >&2; exit 1; }

export APT_DIR="$TMP/apt"
export APT_SIGNING_KEY_ID="$KEY_ID"
bash scripts/build-apt-repo.sh >/dev/null

ARCH="$(dpkg --print-architecture)"
PACKAGES="$APT_DIR/dists/stable/main/binary-$ARCH/Packages"
RELEASE="$APT_DIR/dists/stable/Release"

grep -q "^Package: buddy$" "$PACKAGES" || { echo "buddy missing from Packages" >&2; exit 1; }
grep -q "^Architecture: $ARCH$" "$PACKAGES" || { echo "wrong architecture in Packages" >&2; exit 1; }
grep -q "^Filename: pool/main/b/buddy/" "$PACKAGES" || { echo "wrong pool path in Packages" >&2; exit 1; }
if grep -q " Release$" <<<"$(sed -n '/^SHA256:/,/^SHA512:/p' "$RELEASE")"; then
  echo "Release must not hash itself" >&2
  exit 1
fi
grep -q " main/binary-$ARCH/Packages$" "$RELEASE" || { echo "Release missing Packages hash" >&2; exit 1; }
for index in "main/binary-$ARCH/Packages" "main/binary-$ARCH/Packages.gz"; do
  EXPECTED="$(awk -v file="$index" '/^SHA256:/{inside=1; next} /^SHA512:/{inside=0} inside && $3 == file {print $1}' "$RELEASE")"
  ACTUAL="$(sha256sum "$APT_DIR/dists/stable/$index" | cut -d' ' -f1)"
  [[ -n "$EXPECTED" && "$EXPECTED" == "$ACTUAL" ]] || {
    echo "Release SHA256 for $index does not match the file" >&2
    exit 1
  }
done
gzip -t "$APT_DIR/dists/stable/main/binary-$ARCH/Packages.gz"
cmp -s \
  "$APT_DIR/dists/stable/main/binary-$ARCH/Packages" \
  <(gzip -dc "$APT_DIR/dists/stable/main/binary-$ARCH/Packages.gz") || {
  echo "Packages.gz does not decompress to Packages" >&2
  exit 1
}
DEB_SHA256="$(sha256sum "$DEB" | cut -d' ' -f1)"
grep -q "^SHA256: $DEB_SHA256$" "$PACKAGES" || { echo "Packages SHA256 does not match the .deb" >&2; exit 1; }

APTROOT="$TMP/aptroot"
mkdir -p \
  "$APTROOT/etc/apt/sources.list.d" \
  "$APTROOT/etc/apt/trusted.gpg.d" \
  "$APTROOT/etc/apt/preferences.d" \
  "$APTROOT/state/lists/partial" \
  "$APTROOT/cache/archives/partial" \
  "$APTROOT/log"
gpg --dearmor < "$APT_DIR/KEY.asc" > "$APTROOT/etc/apt/trusted.gpg.d/buddy.gpg"
chmod 0644 "$APTROOT/etc/apt/trusted.gpg.d/buddy.gpg"
printf 'deb [signed-by=%s] file://%s stable main\n' \
  "$APTROOT/etc/apt/trusted.gpg.d/buddy.gpg" "$APT_DIR" \
  > "$APTROOT/etc/apt/sources.list.d/buddy.list"

APT_OPTS=(
  -o "Dir::Etc=$APTROOT/etc/apt"
  -o "Dir::State=$APTROOT/state"
  -o "Dir::Cache=$APTROOT/cache"
  -o "Dir::Log=$APTROOT/log"
  -o "APT::Sandbox::User=$(id -un)"
  -o "Acquire::Check-Valid-Until=false"
)

apt-get "${APT_OPTS[@]}" update >/dev/null
apt-cache "${APT_OPTS[@]}" policy buddy > "$TMP/policy.txt"
grep -q "Candidate: " "$TMP/policy.txt" || { echo "no candidate after apt update" >&2; exit 1; }
grep -q "file:$APT_DIR stable/main" "$TMP/policy.txt" || { echo "candidate does not come from the test repo" >&2; exit 1; }

(
  cd "$TMP"
  apt-get "${APT_OPTS[@]}" download buddy >/dev/null
)
DOWNLOADED="$(find "$TMP" -maxdepth 1 -name 'buddy_*.deb' -print | head -1)"
[[ -n "$DOWNLOADED" ]] || { echo "apt-get download produced no package" >&2; exit 1; }
dpkg-deb --field "$DOWNLOADED" Package Version Architecture | grep -q '^Package: buddy$'

# APT must reject metadata that no longer matches the signed Release file.
# Clear cached lists so APT re-reads the repository instead of reusing them.
rm -rf "$APTROOT/state/lists"
mkdir -p "$APTROOT/state/lists/partial"
printf '\n' >> "$PACKAGES"
if apt-get "${APT_OPTS[@]}" update >"$TMP/tamper.log" 2>&1; then
  echo "apt accepted tampered metadata; signature enforcement failed" >&2
  exit 1
fi
grep -Eq 'Hash Sum mismatch|does not have a Release file|is not signed|NO_PUBKEY|Failed to fetch' "$TMP/tamper.log" || {
  echo "apt rejected tampered metadata but not for the expected reason:" >&2
  cat "$TMP/tamper.log" >&2
  exit 1
}

echo "OK: signed repository verifies, apt update resolves the candidate, apt download works, and tampering is rejected."
