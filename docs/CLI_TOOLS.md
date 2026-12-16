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
- Native desktop control, screenshot interpretation or vision-provider dispatch.
- Durable approval records or a configurable permissions UI.

These capabilities remain tracked by the corresponding GitHub issues. A tool interface or implementation in another package does not mean the CLI can use it.