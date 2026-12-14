#!/usr/bin/env bash
# Proves the install, upgrade, and purge journey for two real .deb files using an
# isolated dpkg root. No system state is modified: dpkg runs with --root under
# fakeroot, and dependencies are force-satisfied because the isolated root has no
# base system installed (real dependency resolution is covered by
# `npm run verify:package`, which runs apt-get --simulate and dpkg --dry-run).
#
# Usage:
#   bash scripts/verify-lifecycle.sh <old-package.deb> <new-package.deb>
#   bash scripts/verify-lifecycle.sh                 # auto-selects the newest
#                                                    # published release below
#                                                    # the version in dist/
set -euo pipefail
export LC_ALL=C
export LANG=C

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

for command in dpkg dpkg-query fakeroot; do
  command -v "$command" >/dev/null || { echo "missing required command: $command" >&2; exit 1; }

done

select_newest_deb() {
  local best=""
  local candidate version
  shopt -s nullglob
  for candidate in dist/buddy_*.deb; do
    version="$(dpkg-deb --field "$candidate" Version)"
    if [[ -z "$best" ]] || dpkg --compare-versions "$version" gt "$(dpkg-deb --field "$best" Version)"; then
      best="$candidate"
    fi
  done
  printf '%s' "$best"
}

download_previous_deb() {
  local current="$1" current_version="$2"
  command -v gh >/dev/null || { echo "gh is not installed" >&2; return 1; }
  local tag version best="" best_version=""
  while IFS= read -r tag; do
    [[ "$tag" == v* ]] || continue
    version="${tag#v}"
    [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+ ]] || continue
    dpkg --compare-versions "$version" ge "$current_version" && continue
    if [[ -z "$best" ]] || dpkg --compare-versions "$version" gt "$best_version"; then
      best="$tag"
      best_version="$version"
    fi
  done < <(gh release list --limit 100 --json tagName --jq '.[].tagName' 2>/dev/null)
  [[ -n "$best" ]] || return 1
  local destination="$PWD/build/previous-${best_version}.deb"
  gh release download "$best" --pattern "buddy_${best_version}_*.deb" --output "$destination" >/dev/null
  printf '%s' "$destination"
}

NEW=""
OLD=""
if [[ $# -ge 2 ]]; then
  OLD="$1"
  NEW="$2"
elif [[ $# -eq 1 ]]; then
  NEW="$1"
else
  NEW="$(select_newest_deb)"
fi

if [[ -z "$NEW" || ! -f "$NEW" ]]; then
  echo "no freshly built package found in dist/; run 'npm run package:deb' first." >&2
  exit 1
fi
if [[ -z "$OLD" ]]; then
  NEW_VERSION="$(dpkg-deb --field "$NEW" Version)"
  AUTO_OLD="$(download_previous_deb "$NEW" "$NEW_VERSION" || true)"
  if [[ -z "$AUTO_OLD" ]]; then
    echo "No previous published release below $NEW_VERSION; skipping the lifecycle test."
    exit 0
  fi
  OLD="$AUTO_OLD"
fi

OLD_VERSION="$(dpkg-deb --field "$OLD" Version)"
NEW_VERSION="$(dpkg-deb --field "$NEW" Version)"
OLD_ARCH="$(dpkg-deb --field "$OLD" Architecture)"
NEW_ARCH="$(dpkg-deb --field "$NEW" Architecture)"
[[ "$OLD_ARCH" == "$NEW_ARCH" ]] || { echo "architectures differ: $OLD_ARCH vs $NEW_ARCH" >&2; exit 1; }
dpkg --compare-versions "$OLD_VERSION" lt "$NEW_VERSION" || {
  echo "the new package must sort after the old one ($NEW_VERSION !> $OLD_VERSION)" >&2
  exit 1
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
DPKG_ROOT="$TMP/root"
mkdir -p "$DPKG_ROOT"

run_dpkg() { fakeroot dpkg --root="$DPKG_ROOT" --force-depends "$@"; }

installed_version() {
  dpkg-query --admindir="$DPKG_ROOT/var/lib/dpkg" -W -f '${Version}' buddy 2>/dev/null || true
}

documents() {
  find "$DPKG_ROOT/usr/share/doc/buddy" -type f 2>/dev/null | sort | xargs -n1 basename 2>/dev/null || true
}

echo "Installing $OLD_VERSION into an isolated root"
run_dpkg --unpack "$OLD" >/dev/null
run_dpkg --configure -a >/dev/null
[[ "$(installed_version)" == "$OLD_VERSION" ]] || {
  echo "dpkg did not register $OLD_VERSION" >&2
  exit 1
}
"$DPKG_ROOT/usr/bin/buddy" --version | grep -q "^buddy $OLD_VERSION$" || {
  echo "the installed binary did not report $OLD_VERSION" >&2
  exit 1
}
DOC_BEFORE="$(documents)"

echo "Upgrading $OLD_VERSION -> $NEW_VERSION"
run_dpkg --unpack "$NEW" >/dev/null
run_dpkg --configure -a >/dev/null
[[ "$(installed_version)" == "$NEW_VERSION" ]] || {
  echo "the upgrade did not produce $NEW_VERSION (still $(installed_version))" >&2
  exit 1
}
"$DPKG_ROOT/usr/bin/buddy" --version | grep -q "^buddy $NEW_VERSION$" || {
  echo "the upgraded binary did not report $NEW_VERSION" >&2
  exit 1
}
if [[ "$(documents)" != "$DOC_BEFORE" ]]; then
  echo "upgrade changed the installed documentation set" >&2
  exit 1
fi

echo "Purging $NEW_VERSION"
run_dpkg --purge buddy >/dev/null
[[ -e "$DPKG_ROOT/usr/bin/buddy" ]] && { echo "purge left /usr/bin/buddy behind" >&2; exit 1; }
[[ -e "$DPKG_ROOT/usr/share/doc/buddy" ]] && { echo "purge left documentation behind" >&2; exit 1; }

echo "OK: install -> upgrade -> purge verified for buddy $OLD_VERSION -> $NEW_VERSION ($OLD_ARCH)."