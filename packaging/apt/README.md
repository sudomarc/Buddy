# BUDDY APT release key

`buddy-archive-key.asc` is the **public** half of the dedicated OpenPGP key that
signs the BUDDY APT repository metadata.

| Item | Value |
|---|---|
| UID | `BUDDY Archive <177128114+sudomarc@users.noreply.github.com>` |
| Fingerprint | `2C4C835729902B14745540D4615EB88727D1710D` |
| Algorithm | Ed25519 (`sign` only) |
| Valid until | 2028-12-13 |

The private key is **not** in this repository. It lives only in:

1. the maintainer's offline GPG home (`~/.config/buddy-release/`, mode `0700`), and
2. the protected `APT_SIGNING_KEY` GitHub Actions secret.

Never commit the private key, its passphrase, or an unencrypted export.

## Verifying the fingerprint

```bash
gpg --show-keys --with-colons packaging/apt/buddy-archive-key.asc \
  | awk -F: '/^fpr:/ {print $10; exit}'
```

The release workflow refuses to publish when the imported signing key does not
match this file, and `scripts/build-apt-repo.sh` refuses to sign when
`APT_EXPECTED_FINGERPRINT` does not match the key it is using.

## Client setup

```bash
sudo install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://sudomarc.github.io/Buddy/apt/KEY.asc \
  | sudo gpg --dearmor --yes -o /etc/apt/keyrings/buddy.gpg
```

The published `KEY.asc` in the APT repository is exported from the same key at
release time. Compare its fingerprint with the value above before trusting it.

## Rotation

1. Generate a new dedicated key and export its public half to a new file.
2. Update `packaging/apt/buddy-archive-key.asc` and the fingerprint in
   `docs/RELEASING.md` through a reviewed pull request.
3. Replace the `APT_SIGNING_KEY` / `APT_SIGNING_KEY_ID` secrets, publish a new
   release, and have clients install the new keyring.
4. Remove the old key from the trusted keyrings on client machines and, if the
   old key is compromised, revoke it (`gpg --quick-revoke-key <FINGERPRINT>`)
   and publish a rotation notice.

Key rotation is not implemented automatically. Until it is, clients keep trusting
the keyring they installed.
