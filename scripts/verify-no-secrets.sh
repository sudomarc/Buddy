#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
export LANG=C

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

fail() {
  echo "secret scan failed: $1" >&2
  exit 1
}

# No private key material may ever live in the repository. The marker is built
# from parts so this scanner does not match its own source.
PRIVATE_MARKER="BEGIN PGP $(printf 'PRIVATE') KEY"
PUBLIC_MARKER="BEGIN PGP $(printf 'PUBLIC') KEY BLOCK"
if git grep -I -l -- "$PRIVATE_MARKER" -- . >/dev/null 2>&1; then
  git grep -I -l -- "$PRIVATE_MARKER" -- . >&2
  fail "private OpenPGP key material is present in tracked files"
fi

PUBLIC_KEY="packaging/apt/buddy-archive-key.asc"
[[ -f "$PUBLIC_KEY" ]] || fail "$PUBLIC_KEY is missing"
grep -q "$PUBLIC_MARKER" "$PUBLIC_KEY" || fail "$PUBLIC_KEY is not a public key"
grep -q "$PRIVATE_MARKER" "$PUBLIC_KEY" && fail "$PUBLIC_KEY contains private key material"

if command -v gpg >/dev/null; then
  FINGERPRINT="$(gpg --batch --with-colons --show-keys "$PUBLIC_KEY" | awk -F: '/^fpr:/ {print $10; exit}')"
  [[ "$FINGERPRINT" =~ ^[0-9A-F]{40,64}$ ]] || fail "could not read a full fingerprint from $PUBLIC_KEY"
  grep -q "$FINGERPRINT" docs/RELEASING.md || fail "docs/RELEASING.md does not mention fingerprint $FINGERPRINT"
  grep -q "$FINGERPRINT" packaging/apt/README.md || fail "packaging/apt/README.md does not mention fingerprint $FINGERPRINT"
fi

# When the release passphrase is available locally, make sure it was not
# committed anywhere in the tree.
PASSPHRASE_FILE="${BUDDY_RELEASE_PASSPHRASE_FILE:-$HOME/.config/buddy-release/passphrase}"
if [[ -f "$PASSPHRASE_FILE" ]]; then
  PASSPHRASE="$(cat "$PASSPHRASE_FILE")"
  if [[ -n "$PASSPHRASE" ]]; then
    if git grep -I -q -F -- "$PASSPHRASE" -- . >/dev/null 2>&1; then
      fail "the release passphrase appears in tracked files"
    fi
  fi
fi

echo "OK: no private key or passphrase material is tracked in the repository."
