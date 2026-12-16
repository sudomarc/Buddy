# Decisions and proposals

## Confirmed product decisions

- ~~Buddy is independent of CHAD.~~ **Reversed 2026-12-14:** the product site now uses the CARBONE visual identity (warm paper, ink, forest/mineral greens, Space Grotesk + Inter, square geometry with hard offset shadows), with a designed dark theme alongside the light theme. The earlier "independent" statement was about independence from CHAD's *engineering stack*, not its brand, and the owner directed CARBONE branding for the site.
- Platforms: mobile and desktop.
- BYOK: the user supplies an API key and chooses the model/provider.
- Memory: automatic and user-editable.
- Device access: both connected services and authorized local-device capabilities.
- Execution: primarily local; no dedicated cloud VM is required for the initial release.
- Autonomy: target autonomous execution for permitted tasks, with safeguards for consequential actions.

## Engineering choices made for the first slice (provisional)

- TypeScript core.
- npm workspaces for the initial monorepo.
- Node.js 22+ as the development/test runtime.
- A provider-neutral `ChatProvider` contract.
- An OpenAI-compatible adapter as the first protocol adapter.
- Explicit allow/ask/deny tool permissions; default deny.
- Encrypted-memory interim hardening: every newly encrypted field uses an independent AES-256-GCM nonce; legacy version-1 records remain readable through the old `iv` field and are re-encrypted with per-field nonces when successfully read; decrypted reads must not replace ciphertext in the persistence cache. This is a compatibility-preserving correction, not completion of the durable-memory or OS-keychain requirements in issues #2 and #3.
- Strict Ajv-backed JSON Schema validation at the ToolRegistry boundary; schemas compile at registration and arguments validate before handler execution.
- The first native ComputerController host targets Linux X11 in a separate `@buddy/computer-x11` package, using `xdotool`, `wmctrl` and `scrot`.
- The shared ComputerController contract includes `stop()`/`reset()`; emergency stop latches until an explicit reset.
- Native control requires a visible, non-focus-stealing `yad` control banner with a Stop button; the adapter fails closed rather than control silently. The embedding app may inject its own indicator.
- The `xmessage` fallback was rejected because it takes keyboard focus and would break typing workflows.
- Wayland-native control is out of scope for the first host; Wayland sessions may opt in to XWayland-only control explicitly.
- The first installable surface is the CLI (`@buddy/cli`), not the desktop app.
- The CLI is distributed as a self-contained Node SEA binary so a Debian package does not depend on the distribution's Node.js version.
- `esbuild` bundles the CLI and `postject` injects the SEA blob; the release build smoke-tests the resulting binary.
- Debian packaging uses `dpkg-deb` with `--root-owner-group`, no maintainer scripts, and a `signed-by=`-scoped APT keyring.
- The APT repository is generated from the exact built `.deb` and signed with a dedicated key held in protected CI secrets; unsigned repositories are never published as trusted.
- The product site is rendered from the same release metadata. If no signing key is configured, the site states that APT is not enabled and offers only the verified direct `.deb`.
- Releases are gated on a `v<version>` tag matching the canonical root `package.json` version; publishing runs only from that tag or an explicit manual dispatch of an existing tag.
- The product site is generated from release metadata with the CARBONE design language: self-hosted Space Grotesk and Inter woff2 (OFL, committed under `packaging/site/fonts/`, no third-party requests), light and dark themes defined separately, and every token pair gated at 4.5:1 contrast by `scripts/verify-site.mjs`.
- `scripts/verify-links.mjs` fetches every external link in the rendered page so a dead destination cannot ship silently.
- The terminal interface is the primary product surface: `buddy` starts it, and it owns the conversational loop, the provider picker, the model picker and hidden key entry.
- The terminal interface is implemented on the Node standard library (raw mode, ANSI, no terminal dependency). A terminal UI framework would add a runtime dependency and a large surface to a binary that must stay self-contained.
- Linux provider credentials are stored through the native Secret Service API exposed by `secret-tool`; there is no production plaintext-file fallback. `auth.json` is legacy migration input only: a migration writes each key to the OS keyring, reads it back byte-for-byte, and deletes the legacy file only after every key verifies. If any entry fails or conflicts, the source file is preserved. Windows Credential Manager and macOS Keychain adapters are disabled in the production factory until their secret handling and native operations pass independent security review and host tests.
- Credential resolution order is: an explicitly requested environment variable, then the saved credential for that provider, then the provider's own environment variables. A saved credential deliberately wins over an ambient environment variable so a key the user entered is not silently replaced by a shell export.
- The built-in provider catalog lists only OpenAI-compatible endpoints, because that is the only protocol `@buddy/core` implements. Native Anthropic and Google adapters are not listed until they exist.
- Provider interfaces expose an optional `stream()` method and the agent runtime emits progress events. Streaming is used only when the caller asks for events and the provider implements it, so capability support is never assumed.
- The terminal interface falls back to numbered menus and line input when standard input is not a terminal, so every flow stays scriptable and testable.

These are implementation choices for the initial slice, not irreversible product decisions.

## Still open

- Desktop framework and OS bridge implementation.
- Mobile framework and native capability boundaries.
- Durable local database and semantic memory retrieval.
- Native Windows Credential Manager and macOS Keychain adapters, including safe stdin/native API secret handling and real host verification; the production factory currently enables Linux Secret Service only.
- Cross-device pairing and synchronization.
- Native Anthropic and Google provider adapters.
- Model discovery and price metadata strategy.
