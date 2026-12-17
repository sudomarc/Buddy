# Local AI setup

## Scope

BUDDY can optionally install a local vision-language model on first launch. The first supported bundled profile is Linux x64 with at least 6 GiB of RAM and 2.5 GB of free disk space. The installer uses a CPU-only llama.cpp build and the official Qwen repository Qwen3-VL-2B-Instruct-GGUF:

- Qwen3VL-2B-Instruct-Q4_K_M.gguf — language model.
- mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf — vision encoder.

The first-run offer is shown only for an interactive profile with no selected provider or model. It is optional; declining does not block BUDDY or other provider configuration. An existing profile is never switched just because a new version of BUDDY is launched.

## Installation and trust

The installer:

1. Queries the official llama.cpp release API and selects the Linux x64 CPU archive.
2. Requires the archive's published SHA-256 digest, validates its size and verifies the downloaded bytes before extraction.
3. Resolves the Qwen repository to an immutable Hugging Face commit SHA.
4. Reads each GGUF's published file size and LFS SHA-256 digest, downloads that exact revision and verifies both files before use.
5. Extracts and stores all components under the user's BUDDY data directory. It does not use sudo, install system packages, compile llama.cpp, modify shell startup files or write provider credentials.

By default, files are stored under ~/.local/share/buddy/local-ai/. XDG_DATA_HOME and BUDDY_DATA_DIR can relocate the data directory. Configuration stays in BUDDY's normal config directory.

## Runtime boundary

The server runs with CPU offload disabled, Jinja chat templates enabled for tool-call parsing, a bounded context size and a maximum of four CPU threads. It binds only to 127.0.0.1:9931; it is not exposed to the LAN. BUDDY records a PID file and checks /proc/<pid>/cmdline before stopping a process. It will not terminate an unrelated service already listening on the selected port.

The installer tests the resulting OpenAI-compatible server. Chat must work or setup fails. Tool-calling and vision are probed independently and are recorded only when the corresponding request succeeds. A model name or repository description is never treated as proof of capability. In particular, a model that passes chat but fails either optional probe can still be used for chat, but it is not enabled for full computer control.

## Commands

- buddy local-ai setup — explicitly install, verify and select the local model.
- buddy local-ai status — inspect support, installed files, server state and tested capabilities.
- buddy local-ai start / buddy local-ai stop — manage only the server process created by BUDDY.
- In the interactive TUI, use /local-ai setup|status|start|stop.

The setup command may download approximately 1.6 GB of model files, in addition to the runtime archive. Progress is reported in the terminal. If a download or check fails, retry setup; any incomplete download is discarded and its expected size and digest are checked again.

## Limitations

- Bundled setup currently supports Linux x64 only; other platforms can continue using their configured providers.
- The model runs on CPU. A low-end Celeron may generate slowly; this is not a performance guarantee.
- Local AI is optional and does not replace the BYOK provider catalog.
- A successful chat probe is required. Vision and tool-calling are optional independent probes; full desktop control remains unavailable unless both pass and the existing X11 consent and safety checks are satisfied.
- The installer has no background updater. A user explicitly reruns setup to install a newer compatible runtime/model.
- Automated tests validate metadata handling, digest requirements, path safety and config isolation. They do not prove inference performance or end-to-end behavior on every CPU.

