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

All tools are marked sensitive. The existing permission policy defaults to deny. Their declared JSON Schemas are compiled when registered, and model-generated arguments are rejected by schema validation and computer-specific checks before native dispatch. A desktop host must implement real native actions; the interface is not an OS driver and does not simulate a working cursor.

## First native host: Linux X11

The first implemented native host is Linux X11 (`@buddy/computer-x11`). Windows and macOS hosts are not implemented yet.

### X11 host

`packages/computer-x11` implements ComputerController for a running X11 session.

- Required binaries: `xdotool`, `wmctrl`, `scrot`, `yad`, and optionally `xdpyinfo` for the XTEST capability check.
- Startup checks: `DISPLAY` must be set, the session must be X11 (a Wayland session is rejected unless `allowXWayland` is explicitly enabled, and then only XWayland clients are controllable), the required binaries must be present, and XTEST must be exposed when `xdpyinfo` is available.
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

The provider message contract supports image parts, and the OpenAI-compatible adapter maps base64 image parts to data URLs. The interactive CLI now has a guarded X11-to-vision bridge in its work branch: it accepts validated PNG captures only, sends them as actual image content to the configured endpoint, requires explicit per-model `vision` and `tool-calling` declarations, and applies a fresh-observation/one-action gate. See `docs/CLI_TOOLS.md` for operator configuration and safety behavior.

This is not yet a verified end-to-end native computer-use release. The TUI requires X11, `xdotool`, `wmctrl`, `scrot`, and a visible `yad` stop indicator. Model capability declarations are operator assertions, not provider discovery. Native X11 integration against a real desktop and a live vision endpoint must pass before the vision-enabled computer-use issue can be marked complete.

## Platform strategy

Implement one native desktop host first, then add the remaining desktop operating systems behind the same contract. Mobile applications can pair with and delegate to a reachable desktop, but must respect Android/iOS sandbox and background-execution rules.
