#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
export LANG=C

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ ! -x build/buddy ]]; then
  echo "build/buddy is missing; run 'npm run build:binary' first." >&2
  exit 1
fi

read -r VERSION DEBIAN_VERSION ARCH < <(node scripts/print-deb-meta.mjs)

# Reproducible builds: a re-run of the same tag must produce the same .deb.
# Derive the timestamp from the tag/commit, not the wall clock.
SOURCE_DATE_EPOCH="${SOURCE_DATE_EPOCH:-$(git log -1 --pretty=%ct 2>/dev/null || date -u +%s)}"
export SOURCE_DATE_EPOCH
case "$SOURCE_DATE_EPOCH" in
  ''|*[!0-9]*) echo "SOURCE_DATE_EPOCH must be an integer, got '$SOURCE_DATE_EPOCH'" >&2; exit 1 ;;
esac
BUILD_DATE="$(date -u -R -d "@$SOURCE_DATE_EPOCH")"

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
chmod 0755 "$STAGE"

install -d "$STAGE/DEBIAN"
install -d "$STAGE/usr/bin"
install -d "$STAGE/usr/share/doc/buddy"
install -d "$STAGE/usr/share/doc/buddy/licenses"
install -d "$STAGE/usr/share/man/man1"
install -d "$STAGE/usr/share/bash-completion/completions"

install -m 0755 build/buddy "$STAGE/usr/bin/buddy"
install -m 0644 packaging/buddy/copyright "$STAGE/usr/share/doc/buddy/copyright"
install -m 0644 packaging/buddy/buddy.bash "$STAGE/usr/share/bash-completion/completions/buddy"

# The binary embeds the Node.js runtime and the bundled JavaScript
# dependencies. Their licences must travel with the package.
copy_license() {
  local name="$1"
  local source
  source="$(node -e '
    const fs = require("node:fs");
    const path = require("node:path");
    const dir = path.dirname(require.resolve(process.argv[1] + "/package.json"));
    const match = fs.readdirSync(dir).find((entry) => /^(licen[cs]e|copying)/i.test(entry));
    if (!match) process.exit(1);
    process.stdout.write(path.join(dir, match));
  ' "$name")"
  if [[ -z "$source" || ! -f "$source" ]]; then
    echo "Could not locate the licence file for $name" >&2
    exit 1
  fi
  install -m 0644 "$source" "$STAGE/usr/share/doc/buddy/licenses/${name}-LICENSE"
}

for dependency in ajv ajv-formats fast-deep-equal fast-uri json-schema-traverse require-from-string; do
  copy_license "$dependency"
done

NODE_LICENSE="$(node -e '
  const fs = require("node:fs");
  const path = require("node:path");
  const candidates = [
    process.env.NODE_LICENSE,
    path.join(path.dirname(process.execPath), "..", "LICENSE"),
    "/usr/share/doc/nodejs/copyright",
  ].filter(Boolean);
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) process.exit(1);
  process.stdout.write(found);
')"
if [[ -z "$NODE_LICENSE" || ! -f "$NODE_LICENSE" ]]; then
  echo "Could not locate the Node.js licence file" >&2
  exit 1
fi
install -m 0644 "$NODE_LICENSE" "$STAGE/usr/share/doc/buddy/licenses/node-LICENSE"

node -e '
  const fs = require("node:fs");
  fs.writeFileSync(process.argv[1], [
    "Embedded runtime: Node.js " + process.versions.node,
    "Runtime licence: licenses/node-LICENSE",
    "Bundled JavaScript dependency licences: licenses/",
    "",
  ].join("\n"));
' "$STAGE/usr/share/doc/buddy/runtime-info.txt"
chmod 0644 "$STAGE/usr/share/doc/buddy/runtime-info.txt"

gzip -9n -c packaging/buddy/buddy.1 > "$STAGE/usr/share/man/man1/buddy.1.gz"
chmod 0644 "$STAGE/usr/share/man/man1/buddy.1.gz"

cat > "$STAGE/usr/share/doc/buddy/changelog.Debian" <<EOF
buddy (${DEBIAN_VERSION}) stable; urgency=medium

  * Release ${VERSION}.

 -- marco_ <177128114+sudomarc@users.noreply.github.com>  $BUILD_DATE
EOF
gzip -9n "$STAGE/usr/share/doc/buddy/changelog.Debian"
chmod 0644 "$STAGE/usr/share/doc/buddy/changelog.Debian.gz"

INSTALLED_SIZE="$(du -sk "$STAGE" | awk '{print $1}')"
sed \
  -e "s/@VERSION@/${DEBIAN_VERSION}/g" \
  -e "s/@ARCH@/${ARCH}/g" \
  -e "s/@INSTALLED_SIZE@/${INSTALLED_SIZE}/g" \
  packaging/buddy/control.in > "$STAGE/DEBIAN/control"
chmod 0644 "$STAGE/DEBIAN/control"

(
  cd "$STAGE"
  find usr -type f -print0 | sort -z | xargs -0 -r md5sum > DEBIAN/md5sums
)
chmod 0644 "$STAGE/DEBIAN/md5sums"

# Normalize timestamps so two builds of the same commit are byte-identical.
find "$STAGE" -print0 | xargs -0 -r touch --no-dereference -d "@$SOURCE_DATE_EPOCH"

mkdir -p dist
OUT="dist/buddy_${DEBIAN_VERSION}_${ARCH}.deb"
dpkg-deb --root-owner-group --build "$STAGE" "$OUT"

echo "Built $OUT"
dpkg-deb --field "$OUT" Package Version Architecture Depends Installed-Size
