# Architecture — initial core slice

## Current boundaries

- providers: provider contract plus an OpenAI-compatible HTTP adapter. The adapter can deliver a completion as server-sent events; an endpoint that ignores the streaming flag is handled by the same normalization path.
- agent: bounded model/tool loop. Tool calls are dispatched through the registry and permission policy. The loop emits progress events (`step-start`, `text-delta`, `tool-call`, `tool-result`, `final`) for interactive front ends.
- tools: tool metadata, risk classification, registry and strict JSON Schema validation at the executable boundary.
- security: explicit allow/ask/deny permission decisions.
- memory: user-scoped contract and volatile in-memory reference implementation.
- computer: typed desktop-control contract and validated tool registration for screenshots, pointer, mouse, keyboard and window operations.
- computer-x11: first native host adapter implementing ComputerController on Linux X11 through xdotool, wmctrl and scrot, with a visible yad control banner and emergency stop.
- cli: the `buddy` command-line surface. It wires the core provider, agent, tool registry and permission policy together, exposes read-only `get_time`, and runs `tui`, `auth`, `providers`, `models`, `doctor`, `demo`, `run`, `version` and `help`.
- tui: the interactive terminal interface. It owns the conversational loop, a raw-mode line editor, arrow-key pickers, hidden key entry and the slash commands. It reads the same provider, credential and model stores the non-interactive commands use.
- config: the CLI configuration layer. It owns the provider catalog, the non-secret `config.json`, the owner-only `auth.json` credential store and the credential resolution order.
- packaging: Debian package metadata, self-contained binary build (Node SEA), APT repository generation, and the static product site. These are build/release boundaries, not runtime modules.

## Computer Engine boundary

ComputerController is the platform boundary. The core package defines the platform-neutral contract and does not synthesize input itself. A native host implements the contract using OS facilities and returns real screen captures and window metadata.

The first implementation is `@buddy/computer-x11` for Linux X11 desktops. It drives `xdotool` for pointer, keyboard and display queries, `wmctrl` for window enumeration and focus, and `scrot` for real PNG screen captures. It refuses to start without `DISPLAY` and required binaries, verifies the XTEST extension, enforces real display and window bounds, serializes actions, propagates cancellation to child processes, and exposes `stop()`/`reset()` for a latching emergency stop. While controlling the computer it shows an always-on-top, non-focus-stealing `yad` banner with a Stop button; a visible indicator is required, so the adapter fails closed if `yad` is unavailable. An embedding desktop app may inject its own indicator instead.

The initial tool adapter exposes screen capture (full screen or region), pointer movement, left/middle/right clicks and double-click, drag, scroll, literal text entry, bounded key chords, window listing and window focus.

All computer tools are classified as sensitive. The permission policy defaults to deny, so no computer action runs until the user explicitly grants the relevant tool permission. Arguments are validated against the registered JSON Schema and then by computer-specific checks before dispatch. The X11 host additionally enforces display/window bounds, cancellation and the visible emergency stop. X11 has no per-application screen-recording or accessibility consent model comparable to macOS, so the adapter cannot request or verify an OS-level grant; this limitation is documented rather than simulated.

Screen captures contain image bytes, but the provider message contract currently supports text only. Vision transport and model capability checks must be implemented before screenshots can be sent to a model for visual reasoning. Returning screenshot bytes from a tool is not end-to-end computer vision.

## CLI and release boundary

`@buddy/cli` is a thin composition layer over `@buddy/core`. It validates its own
arguments strictly, rejects unknown or repeated options, registers only the
read-only `get_time` tool with an explicit routine-risk allow rule. All other
tools remain unavailable and default-deny. Errors do not print stack traces
unless `BUDDY_DEBUG=1`, and diagnostics never print credential values.

## Terminal interface boundary
`buddy` starts the terminal interface. It is implemented on the Node standard
library only: raw mode for key presses, ANSI for presentation, and no terminal
framework dependency. The interface keeps the line editor, the provider and
model pickers and the hidden key prompt on one shared key reader, so a key
pressed while a picker is open is never dropped.

Key entry is hidden: the terminal receives one asterisk per character, never the
value. Credentials are written to `auth.json` inside a `0700` directory with
`0600` permissions, through a temporary file and a rename, so an interrupted
write cannot leave a half-written file. `config.json` holds no secret and is
written with `0644`.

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
- Provider credentials are stored in an owner-only file, not in an OS keychain, and the file is not encrypted at rest.
- Tool schemas use Ajv's draft-07 dialect with standard format validation. Schemas that are invalid or use unsupported keywords are rejected when a tool is registered.
- Confirmation-required actions stop the agent. A confirmation UI/approval callback is not implemented yet.
- No desktop or mobile UI exists yet; the terminal interface is the only interactive surface.
- The terminal interface draws with ANSI escapes and assumes a terminal that understands them; it has no fallback rendering for very limited terminals.
- Native computer control currently supports Linux X11 only. Wayland-native windows, macOS and Windows adapters are not implemented. Wayland sessions can opt in to controlling XWayland clients only.
- The X11 adapter depends on `xdotool`, `wmctrl`, `scrot` and `yad`. It cannot run in a headless session without those tools.
- The X11 adapter cannot verify an OS screen-recording or accessibility permission grant; that consent model does not exist on X11.
- Screenshot bytes are not yet transported to vision-capable models.
- The CLI exposes only `get_time`; desktop-control tools and persistent memory are not wired into it.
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
