# Secure provider credentials

## Production behavior

- Linux: BUDDY uses the desktop Secret Service through `secret-tool`, provided by the `libsecret-tools` package. The Debian package declares `libsecret-tools` as a runtime dependency. A compatible desktop keyring must be installed, running and unlocked for saved credentials to work.
- Windows and macOS: the existing adapters are not enabled by the production vault factory. Their current command-line implementations require additional security fixes and native-host verification before they may store provider secrets.
- Other platforms: no saved provider credentials are supported yet.
- Environment variables remain supported on every platform. BUDDY never falls back to a plaintext credential file.
- `BUDDY_VAULT_BACKEND=file` is rejected. The file-backed vault remains in the codebase for isolated legacy/test uses, not for production provider credentials.

## Commands and migration

`buddy auth login`, the interactive TUI, `buddy run`, and the Electron desktop host use the shared `CredentialVaultService` contract. On Linux they verify the native keyring before use. `buddy auth list` reads saved key labels and fingerprints without printing key values; `buddy auth logout` removes credentials from the native vault.

The old `auth.json` file is plaintext even when it has mode `0600`. BUDDY treats it only as migration input:

1. Open and verify a native OS credential vault first.
2. Read the legacy file only after the vault is available.
3. Store each key in the OS vault and retrieve it again.
4. Compare the retrieved secret byte-for-byte with the legacy value.
5. Delete `auth.json` only after every entry verifies.

If one entry conflicts with a different key already in the OS vault, if any write/read-back fails, or if the legacy file is corrupt, BUDDY preserves the original file and displays a warning. It does not overwrite the existing vault entry or use the legacy value for the session. Back up or resolve the conflict manually before deleting the source file.

When the OS keyring is unavailable, saved legacy keys are not loaded. Use the provider's environment variable or unlock/install the Linux desktop keyring, then run `buddy auth list` or start BUDDY again to retry migration.

## Security boundary and remaining work

Secret Service stores the actual secret in the OS keyring; provider identifiers, labels and timestamps are attributes used to list and retrieve entries. The `secret-tool` search output contains secret values as well as attributes, but BUDDY's parser ignores secret lines and never writes them to logs or metadata. Backend errors are deliberately redacted.

The current production backend gate is Linux-only. Windows Credential Manager and macOS Keychain adapters remain exported for development/reference but cannot be selected by `createBestVault` or `BUDDY_VAULT_BACKEND` until they stop exposing secrets through process arguments and pass native integration tests. Cross-platform support, keyring status UX, and a real desktop-host key-vault smoke test remain open under issue #3.