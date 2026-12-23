# Computer Engine

## Product requirement

Buddy Desktop is intended to control the user's real computer, not just call connected-service APIs. The target interaction surface includes screen capture, pointer movement, mouse clicks, drag and scroll, keyboard text and shortcuts, window enumeration and focus.

## Core contract

The shared TypeScript ComputerController is the boundary between the agent and a native desktop host. The core registers nine validated tools:

- computer_capture_screen
- computer_move_pointer
- computer_click_pointer
- computer_drag_pointer
- computer_scroll_pointer
- computer_type_text
- computer_press_keys
- computer_list_windows
- computer_focus_window

Tools are risk-classified individually: window listing/focus are routine, capture and pointer/mouse actions are sensitive, and literal text entry/key chords are destructive. After the one-time computer consent, the default `libre` mode allows all local computer actions without per-action confirmation. `demande` allows routine inspection and asks for each sensitive or destructive call; `observation` allows only window listing. Financial operations remain confirmation-gated by the core policy. The permission policy defaults to deny for tools without an explicit grant. Declared JSON Schemas are compiled at registration, and model-generated arguments are checked before native dispatch. A desktop host must implement real native actions; the interface is not an OS driver and does not simulate a working cursor.

## First native host: Linux X11

The first implemented native host is Linux X11 (`@buddy/computer-x11`). Windows and macOS hosts are not implemented yet.

### X11 host

`packages/computer-x11` implements ComputerController for a running X11 session.

- Required binaries: `xdotool`, `wmctrl`, `scrot`, `yad`, and optionally `xdpyinfo` for the XTEST capability check.
- Startup checks: `DISPLAY` must be set, the interactive CLI must be running outside a Wayland session, the required binaries must be present, and XTEST must be exposed when `xdpyinfo` is available. The controller's lower-level XWayland option does not enable Wayland in the CLI integration.
- Screen capture: `scrot` writes a real PNG to a private temporary directory, the adapter verifies the PNG signature and IHDR dimensions, enforces a byte limit, and removes the temporary file.
- Pointer and keyboard: `xdotool` performs moves, clicks, double-clicks, drags, wheel scroll, literal text entry through stdin and bounded key chords. Positive scroll deltas move down/right and negative deltas move up/left. Actions are serialized, and a failed drag releases the pressed button best-effort.
- Windows: `wmctrl -l -p -G -x` supplies window metadata; `wmctrl -i -a` focuses a validated window and the adapter confirms the active window.
- Bounds: every point and capture region is checked against the live display geometry before dispatch.
- Cancellation and stop: agent cancellation and the emergency stop abort child processes, and `stop()` latches the controller until `reset()` is called.
- Visible indication: an always-on-top, non-focus-stealing `yad` banner with a Stop button is shown while Buddy acts. The adapter fails closed if no indicator is available. An embedding desktop app may inject its own implementation of `ActivityIndicator`.

The `xmessage` fallback was rejected because it takes keyboard focus, which would break typing workflows.

Run the gated native integration tests on a real X11 desktop:

```bash
BUDDY_X11_INTEGRATION=1 npm run test:x11
```

These tests launch an `xev` window, drive it through the public controller API, verify real X11 events and pointer/window state, exercise cancellation and the visible stop button, and restore focus and pointer position afterward. They skip automatically when the environment variable is unset or no `DISPLAY` is present.

## Required native-host properties

- OS permission checks for accessibility/input and screen capture. On X11 this consent model does not exist; the adapter documents that limitation and validates `DISPLAY`, required binaries and XTEST instead.
- Actual display bounds and window validation.
- Cancellation propagated from the agent runtime.
- Visible indication while Buddy is controlling the computer.
- Immediate emergency stop.
- No hidden persistence or remote-control channel.

Screen contents, browser pages, files and model-generated tool arguments are untrusted. They must not override Buddy's system policy or permission rules.

## Vision and CLI integration status

The provider message contract supports image parts, and the OpenAI-compatible adapter maps base64 image parts to data URLs. The interactive CLI includes a guarded X11-to-vision bridge: it accepts validated PNG captures only, sends them as image content to the configured endpoint, requires explicit per-model `vision` and `tool-calling` declarations, and applies a fresh-observation/one-action gate. Permission modes, emergency stop, one-time approvals and audit behavior are documented in `docs/CLI_TOOLS.md`.

Screenshots larger than 1.5 MiB are losslessly recompressed before upload (dimensions unchanged, so pointer coordinates stay in screen space). If the provider's content safety screening fails on a screenshot, the runtime retries exactly once without the image, replacing it with an honest text note, shows the user a visible degradation notice, journals the event, and clears the capture observation so no computer action is grounded on an image the model never saw. A second failure stops the turn with a clear error; there is no retry loop.

The feature is implemented in the source and exercised by automated tests, but the normal release CI has no real X11 desktop or live vision provider. Therefore the complete native desktop-to-provider experience is not claimed as end-to-end verified. The TUI requires X11, `xdotool`, `wmctrl`, `scrot`, and a visible `yad` stop indicator. Model capability declarations are operator assertions, not provider discovery.

## Platform strategy

Implement one native desktop host first, then add the remaining desktop operating systems behind the same contract. Mobile applications can pair with and delegate to a reachable desktop, but must respect Android/iOS sandbox and background-execution rules.

Measured 2026-12-23 across 14 NVIDIA models on the user's account
(thinking off, 75 s timeout, 1366x768 PNG): no model processed a
screenshot image that night (HTTP 503 safety screening, 400 multimodal
disabled, 404 unavailable, or timeout). Fastest correct chat+tools:
`nvidia/nemotron-3.5-super-vl-120b-a12b` (0.9 s / 1.0 s), then
`nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` (0.8 s / 2.0 s, vision
timeout). Buddy therefore works text+tools first on NVIDIA: captures
stay local, window metadata goes as text, and the image is withheld for
known screening-broken models. No local OCR is bundled; nothing is
downloaded without explicit consent.
