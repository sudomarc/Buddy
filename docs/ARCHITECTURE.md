# Architecture — initial core slice

## Current boundaries

- providers: provider contract plus an OpenAI-compatible HTTP adapter. The adapter can deliver a completion as server-sent events; an endpoint that ignores the streaming flag is handled by the same normalization path.
- agent: bounded model/tool loop. Tool calls are dispatched through the registry and permission policy. The loop emits progress events (`step-start`, `text-delta`, `tool-call`, `tool-result`, `final`) for interactive front ends.
- tools: tool metadata, risk classification, registry and strict JSON Schema validation at the executable boundary.
- security: explicit allow/ask/deny permission decisions.
- memory: user-scoped contract and volatile in-memory reference implementation.
- computer: typed desktop-control contract and validated tool registration for screenshots, pointer, mouse, keyboard and window operations.
- computer-x11: first native host adapter implementing ComputerController on Linux X11 through xdotool, wmctrl and scrot, with a visible yad control banner and emergency stop.
- cli: the `buddy` command-line surface. It wires the core provider, agent, tool registry and permission policy together. The interactive TUI exposes `get_time` and approved, scoped read-only filesystem tools; a guarded X11 computer/vision path is available only for explicitly configured vision + tool-calling models. Non-interactive `run` remains without these interactive-only tools. It runs `tui`, `auth`, `providers`, `models`, `doctor`, `demo`, `run`, `version` and `help`.
- tui: the interactive terminal interface. It owns the conversational loop, a raw-mode line editor, arrow-key pickers, hidden key entry and the slash commands. Saved provider credentials are loaded from the native OS credential service into an ephemeral in-memory session store; they are never persisted by the TUI.
- config: the CLI configuration layer. It owns the provider catalog, non-secret `config.json`, native credential-vault integration, one-time legacy `auth.json` migration and the credential resolution order.
- local-ai: optional first-run and command-driven local model manager. It downloads a prebuilt CPU llama.cpp runtime and pinned Qwen3-VL GGUF files into the user data directory, verifies published SHA-256 digests, starts a loopback-only server, and records only capabilities that pass HTTP probes. See docs/LOCAL_AI.md.
- packaging: Debian package metadata, self-contained binary build (Node SEA), APT repository generation, and the static product site. These are build/release boundaries, not runtime modules.

## Computer Engine boundary

ComputerController is the platform boundary. The core package defines the platform-neutral contract and does not synthesize input itself. A native host implements the contract using OS facilities and returns real screen captures and window metadata.

The first implementation is `@buddy/computer-x11` for Linux X11 desktops. It drives `xdotool` for pointer, keyboard and display queries, `wmctrl` for window enumeration and focus, and `scrot` for real PNG screen captures. It refuses to start without `DISPLAY` and required binaries, verifies the XTEST extension, enforces real display and window bounds, serializes actions, propagates cancellation to child processes, and exposes `stop()`/`reset()` for a latching emergency stop. While controlling the computer it shows an always-on-top, non-focus-stealing `yad` banner with a Stop button; a visible indicator is required, so the adapter fails closed if `yad` is unavailable. An embedding desktop app may inject its own indicator instead.

The initial tool adapter exposes screen capture (full screen or region), pointer movement, left/middle/right clicks and double-click, drag, scroll, literal text entry, bounded key chords, window listing and window focus.

Computer tools carry per-action risk classifications: window listing and focus are routine; screen capture and pointer/mouse operations are sensitive; text entry and key presses are destructive. After one-time consent, the default `libre` mode allows all local computer actions without per-action confirmation; `demande` permits routine actions and asks before each sensitive or destructive call; `observation` permits window listing only and denies captures and actions. The permission policy defaults to deny outside these explicit grants. Arguments are validated against the registered JSON Schema and then by computer-specific checks before dispatch. The X11 host additionally enforces display/window bounds, cancellation and the visible emergency stop. X11 has no per-application screen-recording or accessibility consent model comparable to macOS, so the adapter cannot request or verify an OS-level grant; this limitation is documented rather than simulated.

Provider messages support image parts, and the OpenAI-compatible adapter serializes base64 images to data URLs. The interactive CLI connects the X11 capture tool to that image path with strict PNG validation and explicit model capability configuration. The runtime requires a fresh screenshot from a previous model step before each individual computer action, with a 30-second expiry and one action per capture. Native X11 + live-provider end-to-end verification is still required.

## CLI and release boundary

`@buddy/cli` is a thin composition layer over `@buddy/core`. It validates its own
arguments strictly, rejects unknown or repeated options, registers `get_time` by default. The interactive TUI additionally composes scoped, read-only filesystem tools with one-time approval; a separate X11 controller is composed only when explicitly declared model capabilities and a visible stop indicator are available. Non-interactive commands remain without these interactive tools. Errors do not print stack traces
unless `BUDDY_DEBUG=1`, and diagnostics never print credential values.

## Terminal interface boundary
`buddy` starts the terminal interface. It is implemented on the Node standard
library only: raw mode for key presses, ANSI for presentation, and no terminal
framework dependency. The interface keeps the line editor, the provider and
model pickers and the hidden key prompt on one shared key reader, so a key
pressed while a picker is open is never dropped.

Key entry is hidden: the terminal receives one asterisk per character, never the
value. On Linux, saved provider keys are stored through Secret Service using
`secret-tool`; the CLI requires a verified keyring and fails closed when it is
locked or unavailable. Windows and macOS vault backends are not enabled until
their command-line secret handling and native integration are security-verified.
Provider environment variables remain supported. The old owner-only `auth.json`
is read only for a verified migration: each key is written and read back from
the OS keyring, and the file is removed only after every key verifies. New CLI
operations never write provider keys to `auth.json`. `config.json` holds no
secret and is written with `0644`.

When standard input is not a terminal the interface reads one command per line
instead of drawing, and every picker becomes a numbered list. The same
behaviour is exercised by the test suite and by the pseudo-terminal test, which
drives the real key path.

## Release boundary

The distributable is a Node SEA binary built with esbuild and postject on Linux. It
embeds the Node 22 runtime, so the Debian package depends on system C/C++ libraries,
not on the distribution's Node.js. The package has no maintainer scripts and writes
no configuration or credentials to disk.

The APT repository is generated from the exact `.deb` by `dpkg-scanpackages`, with
`Release`, `InRelease` and `Release.gpg` signed by a dedicated key supplied only
through protected CI secrets. The site is rendered from the same binary/package
metadata. If signing material is absent, the site explicitly states that APT setup
is not enabled and offers only the verified direct `.deb`; it never publishes an
unsigned repository as trusted. See `docs/RELEASING.md`.

## Deliberate limitations

- The OpenAI-compatible adapter is one compatibility protocol, not universal support for every vendor. Native Anthropic and Google adapters are not implemented yet.
- Model pricing is not inferred from model identifiers.
- Memory is volatile in this slice, not persistent or encrypted.
- Linux provider credentials use the verified Secret Service adapter. A plaintext `auth.json` is migration input only and is never a runtime fallback. Windows/macOS native vaults are disabled until their adapters pass independent security review and native verification.
- Tool schemas use Ajv's draft-07 dialect with standard format validation. Schemas that are invalid or use unsupported keywords are rejected when a tool is registered.
- Confirmation-required actions use a one-time interactive TUI approval callback. The non-interactive runtime fails closed when no approval callback is provided.
- No desktop or mobile UI exists yet; the terminal interface is the only interactive surface.
- The terminal interface draws with ANSI escapes and assumes a terminal that understands them; it has no fallback rendering for very limited terminals.
- The interactive CLI computer-control bridge currently supports Linux X11 only. It fails closed in Wayland sessions (including XWayland), macOS and Windows; native adapters for other platforms are not integrated into the TUI.
- The X11 adapter depends on `xdotool`, `wmctrl`, `scrot` and `yad`. It cannot run in a headless session without those tools.
- The X11 adapter cannot verify an OS screen-recording or accessibility permission grant; that consent model does not exist on X11.
- Screenshot-to-model transport is implemented in the guarded CLI path for validated PNG images; live native X11/provider verification and broader platform coverage remain outstanding.
- The CLI currently exposes `get_time`, approved read-only filesystem tools in the interactive TUI, and guarded native X11 computer tools only when the selected model is explicitly configured for vision and tool-calling. Browser automation, file writes/deletes, desktop-app integration and complete durable memory remain unimplemented or incomplete.
- The packaged CLI supports Linux amd64 only. arm64 build support exists in the builder but is not built or tested by the release workflow.
- Production signing key, public APT repository (`stable/main` amd64), and GitHub Pages deployment are configured and verified live for v0.1.3.
- Clean install/upgrade/remove has not been executed in disposable Debian/Ubuntu containers; local verification uses extraction plus `dpkg`/APT simulation and an isolated APT client.

## Tool execution safety

ToolRegistry compiles each tool's declared parameters schema when the tool is registered. Invalid schemas fail registration. The compiled validator runs before every handler invocation, including calls produced by a model or another untrusted caller. Validation errors report schema paths and constraints without including argument values, so rejected input is not copied into logs through exception messages. Tool lookups are exposed as frozen facades and advertised schemas are cloned, so consumers cannot replace the validated handler or risk classification or mutate the executable schema snapshot.

## Next architecture work

1. Add secure credential storage behind a platform-neutral interface.
2. Add durable local memory storage and a migration strategy.
3. Add provider capability declarations, vision transport and provider-specific adapters.
4. Move provider credentials into an OS keychain behind a platform-neutral interface.
5. Add macOS and Windows ComputerController adapters and native Wayland support; wire the X11 adapter into a desktop shell with user-visible activity and stop controls.
6. Connect a mobile client after the desktop host boundary is reliable.
