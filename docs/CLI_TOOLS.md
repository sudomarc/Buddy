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
| `fs_write` | Creates or overwrites a file inside the allowed root, optionally creating parent directories. Content is hidden in the approval preview and never written to the journal. |
| `fs_delete` | Permanently deletes a file or directory (recursive directories require `recursive: true`) inside the allowed root. |
| `shell_run` | Executes a shell command with `/bin/sh -c` in a directory inside the allowed root, with a minimal `PATH`-only environment, bounded output and a timeout. |
| `web_fetch` | Fetches a public HTTPS URL as text (GET only), with redirect revalidation, DNS pinning and SSRF protection. |

Local capability tools are enabled only by the interactive TUI. The default allowed root is the process working directory when `buddy` starts. Start BUDDY from the project directory whose files it should inspect and modify.

By default every capability call requires a separate, explicit confirmation. The opt-in `autonome` autonomy mode (`autonomy: "autonome"` in config) instead allows filesystem, shell and web calls without per-call confirmation; the catastrophic-command denylist and the action journal still apply. The prompt displays a human-readable action and exact arguments; file content written by `fs_write` is shown only by its length, and computer typed text by its length. Only `y` followed by Enter approves that single call; all other answers deny it. A decision is not saved or reused. Non-interactive `buddy run` and the desktop composition do not receive these tools in this slice.

## Filesystem restrictions

- Paths must resolve inside the allowed root. Symlinks whose canonical target resolves outside the root are rejected.
- Final-component symlink following is disabled for file reads where the host supports `O_NOFOLLOW`; writes refuse symlinks at the final component and deletes refuse symlink targets.
- Credential, private-key and secret configuration paths are blocked; hidden entries are omitted from directory listings.
- Deleting an allowed root itself is refused.
- Directory listing and filename search are limited to one directory. Recursive traversal is disabled for search/listing; only `fs_delete` accepts explicit recursive deletion.
- File reads are limited to 128 KiB by default and writes to 1 MiB by default.

## Shell and web restrictions

- `shell_run` runs with only `PATH` (and `DISPLAY`, when detected, so GUI apps can connect to X11) forwarded from the parent environment; provider keys, vault entries and other process secrets are not passed to the child. Output is bounded per stream (128 KiB by default) and the process group is killed on timeout, abort or output overflow (30 s default timeout).
- `web_fetch` accepts HTTPS on port 443 only, refuses URLs with credentials and rejects loopback, private, link-local, multicast and reserved addresses after DNS resolution. DNS results are pinned through the HTTPS request to prevent rebinding, redirects are revalidated (up to 3), and only bounded textual content types are returned (256 KiB default). Fetched content is untrusted data and is shared with the configured model provider.
- `fs_write`, `fs_delete`, `shell_run` and `web_fetch` approvals, denials and outcomes are appended to `~/.config/buddy/tool-actions.log` as JSONL (or the active `BUDDY_CONFIG_DIR`/`XDG_CONFIG_HOME` equivalent). File content, shell command text and URL query strings are never logged; only lengths and short SHA-256 hashes identify those inputs. Redaction still applies to error text.

Canonical path checks and `O_NOFOLLOW` on the final file component do not provide race-free directory traversal equivalent to Linux `openat2`. A process able to concurrently mutate the same directory tree may still create time-of-check/time-of-use races. Do not use this slice as a security boundary against a hostile local process.

## Not exposed by this CLI slice

- Browser automation (Playwright code remains in the desktop package and is not wired into the terminal runtime).
- Native control on Wayland, in scripted/non-interactive sessions, or from the desktop app. X11 computer control is available only in the interactive TUI under the explicit conditions above.
- Networking other than model provider calls and the single-URL `web_fetch` tool (no browser, cookies, uploads or arbitrary HTTP methods).
- Durable approval grants or a configurable permissions UI; every capability call is confirmed individually. The local action journal records decisions but does not re-authorize anything.

These capabilities remain tracked by the corresponding GitHub issues. A tool interface or implementation in another package does not mean the CLI can use it.
## Terminal activity and approvals

Tool activity is presented separately from the model conversation:
- Before execution, the terminal shows a human-readable action and the relevant path or target, not the internal tool identifier or a truncated JSON object.
- After execution, filesystem results are summarized as counts and a short bounded list. File contents remain in the model context so the assistant can analyze them instead of dumping an entire file into terminal output.
- The original tool result is still passed unchanged to the agent. Only the terminal presentation is condensed.
- Approval prompts describe the action and render its arguments as readable key/value lines. Credential-like argument names are masked in the preview. Approval remains one-time and applies only to the exact call.
- Optional token diagnostics are hidden by default. Set `BUDDY_SHOW_USAGE=1` to show token counts after a turn.

The assistant is instructed to reply in the user's language, lead with useful results, execute safe available steps instead of stopping at advice, and clearly identify incomplete or unverified work. These instructions do not grant tools or permissions that the runtime has not provided.

## Model capabilities for computer control

Native X11 computer control is enabled only when the active provider/model pair is explicitly declared as supporting both `vision` and `tool-calling`. Nothing is inferred from model names.

Run `/setup` in an interactive terminal to declare them for the exact model. BUDDY asks two explicit questions:

- Does this model support tool calls (`tool-calling`)?
- Does this model accept images as input (`vision`)?

Answering `y` stores `providers.<provider>.modelCapabilities["<exact model id>"] = ["chat", "tool-calling", "vision"]` in `~/.config/buddy/config.json` (or `BUDDY_CONFIG_DIR` / `XDG_CONFIG_HOME`). Answering `n` leaves the model undeclared; BUDDY will not control the computer for it. Declared capabilities can be edited directly in the config file, but only declare capabilities you trust the model and provider truly support.

After `/models` or `/model <id>`, if the selected model lacks declared capabilities, BUDDY offers to run this declaration flow immediately.

## Native X11 computer control

The interactive TUI can automatically enable native X11 computer control (no manual config edit) when all of the following are true:

- BUDDY is running in an interactive terminal under an X11 session (`DISPLAY` is set and `XDG_SESSION_TYPE` is not `wayland`).
- `xdotool`, `wmctrl`, `scrot`, and `yad` are installed and the controller probe succeeds. `yad` supplies the visible always-on-top stop indicator; without it the controller fails closed.
- You grant one-time consent on first launch (stored in `~/.config/buddy/config.json`, or the active `BUDDY_CONFIG_DIR` / `XDG_CONFIG_HOME` equivalent). If you refuse, computer control stays disabled and BUDDY does not ask again.
- The exact active provider/model pair is explicitly declared as supporting both `vision` and `tool-calling` in config. BUDDY never infers capabilities from model names.

After consent is granted, BUDDY stores `computer.consent` and defaults `computer.mode` to `libre` (all local computer actions allowed without per-action confirmation; switch with `/computer demande` or `/computer observation`). No file edit is required.

Add `modelCapabilities` to the existing provider entry without replacing its current `baseUrl` or other settings. Example for the model id shown by the CLI:

```json
{
  "version": 1,
  "provider": "nvidia",
  "model": "nvidia/nemotron-3.5-super-vl-120b-a12b",
  "providers": {
    "nvidia": {
      "baseUrl": "https://integrate.api.nvidia.com/v1",
      "modelCapabilities": {
        "nvidia/nemotron-3.5-super-vl-120b-a12b": ["chat", "tool-calling", "vision"]
      }
    }
  }
}
```

These capability values are operator assertions, not automatic detection. Do not add `vision` unless the configured endpoint/model really accepts image input, and do not add `tool-calling` unless it accepts tool/function calls. BUDDY never infers support from a model id containing `VL`, `vision`, or similar words. The example is illustrative: preserve the actual endpoint and provider id in the existing file.

Computer permissions are selected with `/computer [libre|demande|observation]`; the default after consent is `libre`. `/computer revoke` revokes the consent itself: the denial is persisted, the session is halted, `/resume` cannot undo it, and granting again goes through `/setup`:
- `libre` allows all local computer actions—including capture, pointer, mouse, text entry and key presses—without per-action confirmation.
- `demande` permits routine window inspection and asks for a separate, one-time approval for every sensitive or destructive action.
- `observation` permits window enumeration only. Capture, pointer and keyboard operations are denied.

Known provider/model limitations override manual declarations. For example, NVIDIA Nemotron 3.5 Lightning is text-only and cannot be declared vision-capable; use `nvidia/nemotron-3.5-super-vl-120b-a12b` for visual computer control.

Before each computer action, BUDDY must capture a new screenshot in an earlier model step. One capture permits at most one action, must be less than 30 seconds old at execution, and its freshness is checked again after any approval prompt. The TUI tells the user that the screenshot will be sent to the configured provider. Emergency stop: `/stop`, `Ctrl+K`, or the visible `yad` Stop control. `/stop`/`Ctrl+K` aborts the active turn and latches computer control until the user explicitly runs `/resume`. All screen content is untrusted input.

Computer actions are appended to `~/.config/buddy/computer-actions.log` as JSONL: intent is journaled before each action (the action is refused if the journal cannot be written), then the outcome. The log records action targets, decisions and outcomes. Raw typed text is not stored (only its length and a short SHA-256); key names are not stored (only their count).

The vision bridge currently accepts validated PNG captures only, checks canonical base64, the PNG signature/IHDR dimensions, a 16,384-pixel dimension limit and a 9 MiB decoded payload limit. JPEG/WebP, native Wayland control, scripted/non-interactive control, desktop-app control and real native integration outside an X11 session are not enabled by this CLI slice.

Do not confuse model access to images with local inference: the image is sent to the endpoint selected by the user, which may be remote.
## Native X11 integration test

After installing the desktop dependencies and running BUDDY from a real X11 session, run:

```bash
BUDDY_X11_INTEGRATION=1 npm run test:x11
```

This exercises the native controller integration tests; it does not validate a live external vision provider or guarantee that a model will reliably complete arbitrary desktop tasks.