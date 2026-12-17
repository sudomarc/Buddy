# CLI tool availability

This document describes the tools exposed by the interactive terminal interface in the current source tree. It is not a claim that every planned BUDDY capability is implemented.

## Available in the interactive terminal

| Tool | Behavior |
|---|---|
| `get_time` | Returns the host's current time in UTC. |
| `fs_read` | Reads a regular file as UTF-8 or base64. |
| `fs_list` | Lists non-hidden entries in one directory. |
| `fs_stat` | Returns metadata for one path. |
| `fs_search` | Matches file and directory names in one directory; it does not search file contents. |

Filesystem tools are enabled only by the interactive TUI. The default allowed root is the process working directory when `buddy` starts. Start BUDDY from the project directory whose files it should inspect.

Every filesystem call requires a separate, explicit confirmation. The prompt displays the tool name and exact arguments. Only `y` followed by Enter approves that single call; all other answers deny it. A decision is not saved or reused. Non-interactive `buddy run` and the desktop composition do not receive these filesystem tools in this slice.

## Filesystem restrictions

- Read-only: no create, update, append, copy, move or delete operations are exposed.
- Paths must resolve inside the allowed root. Symlinks whose canonical target resolves outside the root are rejected.
- Final-component symlink following is disabled for file reads where the host supports `O_NOFOLLOW`.
- Credential, private-key and secret configuration paths are blocked; hidden entries are omitted from directory listings.
- Directory listing and filename search are limited to one directory. Recursive traversal is disabled.
- File reads are limited to 128 KiB by default.

Canonical path checks and `O_NOFOLLOW` on the final file component do not provide race-free directory traversal equivalent to Linux `openat2`. A process able to concurrently mutate the same directory tree may still create time-of-check/time-of-use races. Do not use this slice as a security boundary against a hostile local process.

## Not exposed by this CLI slice

- Browser automation (Playwright code remains in the desktop package and is not wired into the terminal runtime).
- Shell or arbitrary command execution.
- Filesystem writes or destructive operations.
- Native control on Wayland, in scripted/non-interactive sessions, or from the desktop app. X11 computer control is available only in the interactive TUI under the explicit conditions above.
- Durable approval records or a configurable permissions UI.

These capabilities remain tracked by the corresponding GitHub issues. A tool interface or implementation in another package does not mean the CLI can use it.
## Terminal activity and approvals

Tool activity is presented separately from the model conversation:
- Before execution, the terminal shows a human-readable action and the relevant path or target, not the internal tool identifier or a truncated JSON object.
- After execution, filesystem results are summarized as counts and a short bounded list. File contents remain in the model context so the assistant can analyze them instead of dumping an entire file into terminal output.
- The original tool result is still passed unchanged to the agent. Only the terminal presentation is condensed.
- Approval prompts describe the action and render its arguments as readable key/value lines. Credential-like argument names are masked in the preview. Approval remains one-time and applies only to the exact call.
- Optional token diagnostics are hidden by default. Set `BUDDY_SHOW_USAGE=1` to show token counts after a turn.

The assistant is instructed to reply in the user's language, lead with useful results, execute safe available steps instead of stopping at advice, and clearly identify incomplete or unverified work. These instructions do not grant tools or permissions that the runtime has not provided.

## Native X11 computer control

The interactive TUI can automatically enable native X11 computer control (no manual config edit) when all of the following are true:

- BUDDY is running in an interactive terminal under an X11 session (`DISPLAY` is set and `XDG_SESSION_TYPE` is not `wayland`).
- `xdotool`, `wmctrl`, `scrot`, and `yad` are installed and the controller probe succeeds. `yad` supplies the visible always-on-top stop indicator; without it the controller fails closed.
- You grant one-time consent on first launch (stored in `~/.config/buddy/config.json`, or the active `BUDDY_CONFIG_DIR` / `XDG_CONFIG_HOME` equivalent). If you refuse, computer control stays disabled and BUDDY does not ask again.
- The exact active provider/model pair is explicitly declared as supporting both `vision` and `tool-calling` in config. BUDDY never infers capabilities from model names.

After consent is granted, BUDDY stores `computer.consent` and defaults `computer.mode` to `demande` (routine actions allowed by policy where safe, sensitive/destructive actions require explicit confirmation). No file edit is required.

Add `modelCapabilities` to the existing provider entry without replacing its current `baseUrl` or other settings. Example for the model id shown by the CLI:

```json
{
  "version": 1,
  "provider": "custom",
  "model": "nvidia/nemotron-3.5-super-vl-120b-a12b",
  "providers": {
    "custom": {
      "baseUrl": "KEEP_YOUR_EXISTING_BASE_URL",
      "modelCapabilities": {
        "nvidia/nemotron-3.5-super-vl-120b-a12b": ["chat", "tool-calling", "vision"]
      }
    }
  }
}
```

These capability values are operator assertions, not automatic detection. Do not add `vision` unless the configured endpoint/model really accepts image input, and do not add `tool-calling` unless it accepts tool/function calls. BUDDY never infers support from a model id containing `VL`, `vision`, or similar words. The example is illustrative: preserve the actual endpoint and provider id in the existing file.

Computer permissions are selected with `/computer [libre|demande|observation]`; the default after consent is `demande`:
- `libre` permits routine and sensitive actions without a prompt; destructive text entry and key presses still require confirmation.
- `demande` permits routine window inspection and asks for a separate, one-time approval for every sensitive or destructive action.
- `observation` permits window enumeration only. Capture, pointer and keyboard operations are denied.

Before each computer action, BUDDY must capture a new screenshot in an earlier model step. One capture permits at most one action, must be less than 30 seconds old at execution, and its freshness is checked again after any approval prompt. The TUI tells the user that the screenshot will be sent to the configured provider. Emergency stop: `/stop`, `Ctrl+K`, or the visible `yad` Stop control. `/stop`/`Ctrl+K` aborts the active turn and latches computer control until the user explicitly runs `/resume`. All screen content is untrusted input.

Computer actions are appended to `~/.config/buddy/computer-actions.log` as JSONL. The log records action targets, decisions and outcomes. Raw typed text is not stored (only its length and a short SHA-256); key names are not stored (only their count).

The vision bridge currently accepts validated PNG captures only, checks canonical base64, the PNG signature/IHDR dimensions, a 16,384-pixel dimension limit and a 9 MiB decoded payload limit. JPEG/WebP, native Wayland control, scripted/non-interactive control, desktop-app control and real native integration outside an X11 session are not enabled by this CLI slice.

Do not confuse model access to images with local inference: the image is sent to the endpoint selected by the user, which may be remote.
## Native X11 integration test

After installing the desktop dependencies and running BUDDY from a real X11 session, run:

```bash
BUDDY_X11_INTEGRATION=1 npm run test:x11
```

This exercises the native controller integration tests; it does not validate a live external vision provider or guarantee that a model will reliably complete arbitrary desktop tasks.