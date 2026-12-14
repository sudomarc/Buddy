#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
export LANG=C

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

DIST_DIR="${DIST_DIR:-dist}"
APT_DIR="${APT_DIR:-build/apt}"
SUITE="${SUITE:-stable}"
COMPONENT="${COMPONENT:-main}"
PACKAGE="${PACKAGE:-buddy}"
ORIGIN="${ORIGIN:-Buddy}"
LABEL="${LABEL:-Buddy}"
DESCRIPTION="${DESCRIPTION:-Buddy personal AI agent APT repository}"
ALLOW_UNSIGNED="${ALLOW_UNSIGNED:-0}"

# Reproducible metadata: derive the Release date from the tag/commit.
SOURCE_DATE_EPOCH="${SOURCE_DATE_EPOCH:-$(git log -1 --pretty=%ct 2>/dev/null || date -u +%s)}"
export SOURCE_DATE_EPOCH
case "$SOURCE_DATE_EPOCH" in
  ''|*[!0-9]*) echo "SOURCE_DATE_EPOCH must be an integer, got '$SOURCE_DATE_EPOCH'" >&2; exit 1 ;;
esac
RELEASE_DATE="$(date -u -R -d "@$SOURCE_DATE_EPOCH")"

shopt -s nullglob
DEBS=("$DIST_DIR"/"${PACKAGE}"_*.deb)
if [[ ${#DEBS[@]} -eq 0 ]]; then
  echo "No $PACKAGE .deb files found in $DIST_DIR; run 'npm run package:deb' first." >&2
  exit 1
fi

declare -A ARCH_SET=()
for deb in "${DEBS[@]}"; do
  arch="$(dpkg-deb --field "$deb" Architecture)"
  name="$(dpkg-deb --field "$deb" Package)"
  [[ "$name" == "$PACKAGE" ]] || { echo "$deb is package '$name', expected '$PACKAGE'" >&2; exit 1; }
  ARCH_SET["$arch"]=1
done
ARCHS="$(printf '%s\n' "${!ARCH_SET[@]}" | sort | paste -sd' ' -)"

KEY_ID="${APT_SIGNING_KEY_ID:-}"
if [[ -z "$KEY_ID" ]]; then
  if [[ "$ALLOW_UNSIGNED" == "1" ]]; then
    echo "WARNING: building an UNSIGNED repository (local validation only)." >&2
  else
    echo "APT_SIGNING_KEY_ID is not set. Configure a dedicated signing key or set ALLOW_UNSIGNED=1 for local validation." >&2
    exit 1
  fi
fi

rm -rf "$APT_DIR"
POOL_REL="pool/${COMPONENT}/${PACKAGE:0:1}/${PACKAGE}"
mkdir -p "$APT_DIR/$POOL_REL"
for deb in "${DEBS[@]}"; do
  cp "$deb" "$APT_DIR/$POOL_REL/"
done

for arch in $ARCHS; do
  index_dir="$APT_DIR/dists/$SUITE/$COMPONENT/binary-$arch"
  mkdir -p "$index_dir"
  (
    cd "$APT_DIR"
    dpkg-scanpackages -a "$arch" pool /dev/null
  ) > "$index_dir/Packages"
  gzip -9n -c "$index_dir/Packages" > "$index_dir/Packages.gz"
  echo "Indexed $arch: $(grep -c '^Package: ' "$index_dir/Packages") package(s)"
done

RELEASE_DIR="$APT_DIR/dists/$SUITE"
rm -f "$RELEASE_DIR/InRelease" "$RELEASE_DIR/Release" "$RELEASE_DIR/Release.gpg"
RELEASE_TMP="$(mktemp)"
PASS_FILE=""
VERIFY_HOME=""
cleanup() {
  rm -f "$RELEASE_TMP"
  [[ -z "$PASS_FILE" ]] || rm -f "$PASS_FILE"
  [[ -z "$VERIFY_HOME" ]] || rm -rf "$VERIFY_HOME"
}
trap cleanup EXIT
apt-ftparchive \
  -o "APT::FTPArchive::Release::Origin=$ORIGIN" \
  -o "APT::FTPArchive::Release::Label=$LABEL" \
  -o "APT::FTPArchive::Release::Suite=$SUITE" \
  -o "APT::FTPArchive::Release::Codename=$SUITE" \
  -o "APT::FTPArchive::Release::Architectures=$ARCHS" \
  -o "APT::FTPArchive::Release::Components=$COMPONENT" \
  -o "APT::FTPArchive::Release::Description=$DESCRIPTION" \
  -o "APT::FTPArchive::Release::Date=$RELEASE_DATE" \
  release "$RELEASE_DIR" > "$RELEASE_TMP"
mv "$RELEASE_TMP" "$RELEASE_DIR/Release"

if [[ -n "$KEY_ID" ]]; then
  SIGN_ARGS=(--batch --yes --local-user "$KEY_ID")
  if [[ -n "${APT_SIGNING_KEY_PASSPHRASE:-}" ]]; then
    PASS_FILE="$(mktemp)"
    chmod 0600 "$PASS_FILE"
    printf '%s' "$APT_SIGNING_KEY_PASSPHRASE" > "$PASS_FILE"
    SIGN_ARGS+=(--pinentry-mode loopback --passphrase-file "$PASS_FILE")
  fi
  gpg "${SIGN_ARGS[@]}" --clearsign --output "$RELEASE_DIR/InRelease" "$RELEASE_DIR/Release"
  gpg "${SIGN_ARGS[@]}" --armor --detach-sign --output "$RELEASE_DIR/Release.gpg" "$RELEASE_DIR/Release"
  gpg --batch --yes --armor --export "$KEY_ID" > "$APT_DIR/KEY.asc"
  FINGERPRINT="$(gpg --batch --with-colons --list-keys "$KEY_ID" | awk -F: '/^fpr:/ {print $10; exit}')"
  if [[ -n "${APT_EXPECTED_FINGERPRINT:-}" && "$FINGERPRINT" != "$APT_EXPECTED_FINGERPRINT" ]]; then
    echo "Signing key fingerprint $FINGERPRINT does not match APT_EXPECTED_FINGERPRINT $APT_EXPECTED_FINGERPRINT." >&2
    exit 1
  fi
  printf '%s\n' "$FINGERPRINT" > "$APT_DIR/KEY.fingerprint"
  echo "Signed with $FINGERPRINT"
else
  : > "$APT_DIR/UNSIGNED"
fi

# Verify the public metadata independently, using a throwaway keyring that only
# trusts the exported public key.
if [[ -n "$KEY_ID" ]]; then
  VERIFY_HOME="$(mktemp -d)"
  GNUPGHOME="$VERIFY_HOME" gpg --batch --import "$APT_DIR/KEY.asc" >/dev/null 2>&1
  GNUPGHOME="$VERIFY_HOME" gpg --batch --verify "$RELEASE_DIR/InRelease" >/dev/null 2>&1
  GNUPGHOME="$VERIFY_HOME" gpg --batch --verify "$RELEASE_DIR/Release.gpg" "$RELEASE_DIR/Release" >/dev/null 2>&1
  echo "Verified InRelease and Release.gpg with the exported public key."
fi

echo "APT repository: $APT_DIR (suite=$SUITE component=$COMPONENT arch=$ARCHS)"
if [[ -f "$APT_DIR/UNSIGNED" ]]; then
  echo "Repository is UNSIGNED and must not be published as trusted."
fi
