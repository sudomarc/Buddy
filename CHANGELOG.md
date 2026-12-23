# Changelog

All notable changes to BUDDY are recorded here. A change is only listed when the
implementation and its verification exist.

## 0.7.23 — 2026-12-23

- **NVIDIA latency:** thinking disabled by default on NVIDIA (`chat_template_kwargs: { enable_thinking: false }`, output capped at 4096 tokens), default model stays `nvidia/nemotron-3.5-super-vl-120b-a12b` (bench 2026-12-23, thinking off: chat 0.9s, tool calling 1.0s; GLM/Kimi/Qwen alternatives timed out or crawled), and screenshots are withheld up front for that model because NVIDIA safety screening refuses them (HTTP 503 measured), so Buddy works from the window list and text instead of dying on the capture, 60s provider timeout and 30s streaming idle timeout with clear errors, timeouts never multiplied by silent retries, retries announced, visible elapsed-time waiting indicator in the TUI, bounded conversation history, old screenshot images removed from later payloads, memory context capped.
- **Screenshot safety-screening degradation:** when a provider's content safety screening fails on a desktop screenshot (seen live with NVIDIA: the turn died after capture), the runtime now retries exactly once without the image, replaced by an honest text note, shows a visible degradation notice, journals the event, and clears the capture observation so no action is grounded on an unseen image. Screenshots over 1.5 MiB are losslessly recompressed before upload, dimensions unchanged.

## 0.7.22 — 2026-12-23

- **Official NVIDIA provider, `custom` retired:** `nvidia` joins the catalog (https://integrate.api.nvidia.com/v1, `NVIDIA_API_KEY`, default model `nvidia/nemotron-3.5-super-vl-120b-a12b`) in `buddy providers`, `/providers`, `/provider nvidia`, `/connect nvidia`, `/models` and `buddy auth login|list|logout nvidia`. A legacy `custom` config pointing at NVIDIA migrates automatically, model and vault credential included; a `custom` config pointing elsewhere returns to unconfigured with a clear notice, its entry and credential preserved and signalled, never silently dropped.
- **Factory reset:** `buddy reset [--dry-run] [--yes] [--keep-local-ai]` erases all Buddy state (config, memory, journal, missions, connectors and consents, voice, paired devices, autonomy, daemon unit, CLI data, OS-vault credentials when accessible) after printing the exact paths and requiring the user to type RESET. The downloaded local-AI model is removed too unless `--keep-local-ai` is given. The installed package and files outside Buddy directories are never touched; symlinks are never followed.

## 0.7.21 — 2026-12-23

- **Framed initiative (Palier 7):** `buddy initiative scan|list|rate|stats|config`. Scheduled check-ins run by the daemon, quiet hours with zero initiatives, per-topic propose/act modes, avoid list, more/less dial, dedupe against spam, detection of open tasks/goals/computer/daemon changes, honest useful-ratio measurement (target at least 2 of 3).

## 0.7.20 — 2026-12-23

- **Phone and continuity (Palier 6):** installable low-data web companion served by Buddy (`buddy companion pair|serve|devices|revoke`), explicit pairing code, per-device token hashed at rest and revocable, approvals decided from the phone (`buddy approval request`), notifications by type, offline operation queue synced idempotently, same tasks/memory/missions as the PC, HTTPS with --cert/--key.

## 0.7.19 — 2026-12-23

- **Background autonomy (Palier 5):** `buddy mission plan|list|show|run|resume|report`. Steps, dependencies and success criteria written before running; independent steps in parallel; state checkpointed after every batch; blockers journaled and the rest continues; time/step budgets stop cleanly; missions left running by a crash resume on daemon start; final report is verified/failed/blocked with proofs (exit codes, output hashes), never claims.

## 0.7.18 — 2026-12-23

- **Connected hands (Palier 4):** per-account connectors (mail, calendar, tasks, GitHub, messages webhook) with separate consent, individual revocation, tokens in the vault and never printed. `buddy mail list|draft|send-draft` (draft first, sending needs explicit approval), `buddy calendar list|slot|add`, `buddy github issues|pr`, `buddy web fetch|shot`, `buddy shell --yes` with hard denylist. External content is wrapped as untrusted data, never instructions. Every action journaled.

## 0.7.17 — 2026-12-23

- **Voice (Palier 3):** `buddy voice status|config|chat|wake|stop`, `buddy speak`, `buddy listen`. French first, configurable voice/speed/wake word. Local engines (whisper.cpp, piper, espeak-ng) when already installed, otherwise the configured provider's audio endpoints (BYOK); local voice models are never downloaded without explicit consent. Visible microphone indicator, interruption with `buddy voice stop`, local intents (brief, status, analyze, task, remember, recall) executed and reported by voice.

## 0.7.16 — 2026-12-23

- **Living memory (Palier 2):** `buddy memory add|list|search|correct|forget|export|import|profile` plus `buddy remember` / `buddy forget`, backed by the core AES-256-GCM encrypted store with the key in the vault. Categories include person/project/goal/preference. Search ranks by relevance (accent-insensitive). Conversation capture is framed ("retiens que…", "je préfère…") and journaled; only memories relevant to a prompt enter the model context, capped.

## 0.7.15 — 2026-12-23

- **Presence (Palier 1):** `buddy daemon install --yes [--brief-time HH:MM]` installs a background daemon (systemd user service when available, supervised process otherwise) after one clear consent, revocable with `buddy daemon uninstall` or `buddy autonomy off`. The supervisor restarts the worker after a crash. `buddy status`, `buddy journal`, `buddy brief` and `buddy task add|list|done` are real commands; the daemon generates the morning brief at the configured time and journals every action with its proof.

## 0.7.14 — 2026-12-23

- **Release pipeline repair:** the v0.7.13 tag already existed on an orphan auto-bump commit from 2026-12-20 that never reached main, and a duplicated unreachable block in the Release workflow made the version-changed path fail before tagging. The duplicate block is removed and the release ships as 0.7.14, tagged on the merge commit. The 0.7.13 entry below describes the same Palier 0 content.

## 0.7.13 — 2026-12-23 (tag burned, never published)

- **Release truth (Palier 0):** the v0.7.12 tag predated the local-AI and autonomy/analyze merges, so the published package did not contain those commands. This release is tagged after them, and `scripts/verify-announced-commands.mjs` now runs against the extracted package binary in CI and in the release pipeline, failing if `buddy analyze`, `buddy local-ai status` or the exact version are missing from the shipped CLI. A negative test proves the guard rejects a binary missing the announced commands.
- **`buddy analyze` command:** the read-only PC analysis module is now wired as a real CLI command (`buddy analyze [--json]`), printing disk, memory, load, failed user services, dirty Git repositories and proposals without changing anything.
- **Documentation truth:** README status rewritten to describe the shipped product (autonomy mode, analyze, strictly optional local AI, encrypted memory store in core, desktop/mobile as unpublished shells), stale 0.1.3 references removed, and `docs/RELEASING.md` corrected on the workflow's automatic patch bump.

## Unreleased — 2026-12-17

- **Autonomous computer control:** the default `libre` mode now honors its explicit destructive-risk grant for typing and key presses, so local computer actions do not require per-action confirmation after the one-time consent. The `demande` and `observation` modes retain their separate behavior.
- **Verified model capability limits:** setup no longer accepts a manual `vision` declaration for NVIDIA Nemotron 3.5 Lightning (text-only) and points to the Super VL model for visual tasks.

- **Automated release on merge:** every merge to `main` now bumps the patch version, creates a `vX.Y.Z` tag, and triggers the GitHub Actions release pipeline (Debian package, signed APT repository, GitHub Release, and website update). No manual tagging or release step is needed.

- **Interactive setup (`/setup`):** declares model capabilities (`vision`, `tool-calling`) for the exact provider/model pair, records computer consent and mode, and shows X11 readiness. After `/models` or `/model`, BUDDY prompts to declare missing capabilities instead of showing a raw JSON snippet.
- **Recoverable screenshot guard:** a computer action attempted before a fresh capture is reported as a recoverable tool error instead of aborting the turn; the model can capture and retry. No action is ever executed without a fresh observation.
- **Local capability tools in the interactive CLI:** adds confirmed `fs_write`, `fs_delete`, `shell_run` and `web_fetch` tools alongside the existing read-only filesystem and X11 computer tools.
- **Safety boundaries:** filesystem mutations are confined to the allowed project root with symlink/secret-path guards; `shell_run` uses a minimal `PATH`-only environment, bounded output, timeout and process-group kill; `web_fetch` is GET/HTTPS-only on port 443 with DNS-pinned SSRF checks and redirect revalidation.
- **Permissions and journal:** every capability call requires a separate one-time confirmation. Approvals, denials and outcomes are appended to `~/.config/buddy/tool-actions.log` without file content, shell command text or URL query strings.

## 0.7.3 — 2026-12-17

- **Local capability tools in the interactive CLI:** adds confirmed `fs_write`, `fs_delete`, `shell_run` and `web_fetch` tools alongside the existing read-only filesystem and X11 computer tools.
- **Safety boundaries:** filesystem mutations are confined to the allowed project root with symlink/secret-path guards; `shell_run` uses a minimal `PATH`-only environment, bounded output, timeout and process-group kill; `web_fetch` is GET/HTTPS-only on port 443 with DNS-pinned SSRF checks and redirect revalidation.
- **Permissions and journal:** every capability call requires a separate one-time confirmation. Approvals, denials and outcomes are appended to `~/.config/buddy/tool-actions.log` without file content, shell command text or URL query strings.

## 0.7.3 — 2026-12-17

- **Release republish:** version bump to publish under a clean unused tag (`v0.7.3`) after `v0.7.2` was already taken on origin.

## 0.7.2 — 2026-12-17

- **Release republish:** version bump to republish the auto X11 computer-control consent rollout under a clean unused tag (`v0.7.2`).

## 0.7.1 — 2026-12-17

- **Auto computer control (X11, opt-in consent):** the interactive TUI detects a local X11 host and, on first launch only, asks for explicit consent before enabling native computer control. The decision is stored in config (`computer.consent`) and is not asked again.
- **Safe defaults:** after consent, computer mode defaults to `demande` (routine actions allowed by policy where safe; sensitive/destructive actions require explicit per-action confirmation). Destructive/financial actions remain confirmation-gated by policy.
- **Model capability gate:** computer tools are exposed only when the active model is explicitly declared with `vision` and `tool-calling`; BUDDY shows a clear actionable message when capabilities are missing.
- **Emergency stop:** added `Ctrl+K` global stop shortcut (same latch/abort behavior as `/stop`), with resume via `/resume`; actions/decisions/stop/consent are journaled locally without logging secrets or typed text.

## 0.7.0 — 2026-12-16

- **Guarded computer control in the interactive CLI (Linux X11):** adds window
  enumeration/focus, validated screen capture, pointer movement, mouse actions,
  literal text entry and bounded key chords when the selected model is explicitly
  configured for both vision and tool calling.
- **Three permission modes:** `libre` permits routine and sensitive actions while
  destructive input still requires confirmation; `demande` (default) allows
  routine actions and asks before each sensitive or destructive call;
  `observation` permits window enumeration only and denies capture and control.
  Change the mode with `/computer`.
- **Fresh-observation guard:** every computer action requires a screenshot from a
  previous model step, less than 30 seconds old at execution, and each capture is
  consumed by one action only. Freshness is checked again after user approval.
- **Emergency stop and audit:** `/stop` halts active computer control and the
  running turn; `/resume` explicitly re-arms it. The JSONL action log records
  targets, decisions and outcomes without storing typed text or key names.
- **Recovery integrity:** operation snapshots are serialized and replaced
  atomically; computer actions are not automatically replayed during recovery.
- **Platform boundary:** the interactive integration is Linux X11 only. It
  requires `xdotool`, `wmctrl`, `scrot` and a visible `yad` stop indicator.
  Wayland, native Windows/macOS control, and desktop/mobile UI integration are
  not included in this release.

## 0.1.3 — 2026-12-14

- **Terminal interface**: `buddy` now starts an interactive terminal interface
  instead of printing help. It has a raw-mode line editor with history, streamed
  assistant replies, tool-call and tool-result lines, a per-turn footer with the
  provider, model, step count and token usage, and a ctrl+c cancel for a running
  turn.
- **Provider, model and key management**: `/connect` opens a provider picker and
  hidden key entry, `/models` opens a model picker fed by the provider's
  `/models` endpoint, and `/provider`, `/model`, `/key`, `/session`, `/clear`,
  `/help` and `/quit` cover the rest. Every picker falls back to a numbered list
  when standard input is not a terminal, so the whole flow stays scriptable.
- **Credentials**: `buddy auth login|list|logout` stores a provider key in
  `~/.config/buddy/auth.json` (or `$XDG_CONFIG_HOME/buddy`, or
  `BUDDY_CONFIG_DIR`), written atomically with owner-only permissions (`0600` in
  a `0700` directory). The key is never printed; listings show a short sha256
  fingerprint only. `buddy auth login --key-stdin` reads the key from standard
  input for scripts.
- **Credential resolution**: an explicitly requested environment variable wins,
  then the stored credential, then the provider's own environment variables.
- **Provider catalog**: `buddy providers` lists the built-in OpenAI-compatible
  endpoints (OpenAI, OpenRouter, Groq, DeepSeek, Mistral, Together, xAI, Ollama,
  LM Studio, vLLM) plus any configured custom endpoint. Native Anthropic and
  Google endpoints are not listed because no adapter for them exists.
- **Configured runs**: `buddy run` and `buddy models` use the configured provider
  and model when `--base-url` and `--model` are omitted.
- **Streaming**: the OpenAI-compatible adapter can deliver a completion as
  server-sent events, and the agent runtime reports progress events. An endpoint
  that ignores the streaming flag falls back to a normal completion, and a
  provider that cannot stream is never asked to.
- **Diagnostics**: `buddy doctor` now reports the configured provider, where its
  credential comes from and the permissions of the credential file.
- **Tests**: coverage for streaming and event handling in the core, for the
  configuration, credential and model-reference rules, for the line editor and
  palette, and end-to-end tests of the terminal interface, including a
  pseudo-terminal test that drives the real key path.

## 0.1.2 — 2026-12-14

- **Product site identity**: the page now uses the CARBONE design language — warm
  paper `#f7f3e8` with near-black ink, forest green as the structural accent and the
  bright mineral green as punctuation, square geometry with frank borders and offset
  hard shadows, Space Grotesk for display and Inter for reading. Light and dark
  themes are designed separately, not inverted.
- **Typography**: Space Grotesk and Inter are self-hosted (latin subset, woff2, OFL
  licence committed) so the page makes no third-party font requests.
- **Site verification**: `scripts/verify-site.mjs` now computes WCAG contrast for
  every CARBONE token pair in both themes (floor 4.5:1), checks document language,
  heading order and the presence of the identity tokens. New
  `scripts/verify-links.mjs` fetches every external link and fails on a dead
  destination; both run in `npm run site:build` and in CI.
- **Reproducible site metadata**: `sitemap.xml` lastmod comes from
  `SOURCE_DATE_EPOCH` (tag commit epoch), matching the Debian build.
- **Docs**: the decision log records the reversal of the earlier "independent of
  CHAD" brand statement.

## 0.1.1 — 2026-12-14

- **Product site**: the APT-enabled page now documents the direct `.deb` download,
  its SHA-256, the install command, and the fact that a local install does not
  configure the repository or receive automatic updates.
- **Packaging**: the `.deb` build is reproducible. The same tag now produces
  byte-identical packages (`SOURCE_DATE_EPOCH` is derived from the commit, and
  staged timestamps are normalized). Previously the changelog used the build date
  and archive timestamps varied, so re-running a release changed the checksums.
- **APT metadata**: the `Release` date is derived from `SOURCE_DATE_EPOCH`.
- **Verification**: added `scripts/verify-lifecycle.sh`, which installs one `.deb`
  into an isolated dpkg root, upgrades it to a newer one, and purges it
  (`npm run verify:lifecycle`). It is part of the PR CI.

## 0.1.0 — 2026-12-14

First installable release.

- **CLI** (`buddy --version | help | models | doctor | demo | run`) over the core
  provider contract, agent loop, tool registry and permission policy.
- **Debian package** `buddy 0.1.0` for Linux `amd64`: self-contained Node SEA
  binary (`Node.js` embedded — no `nodejs` dependency), man page, bash completion,
  copyright, changelog, and the Node/Ajv licence set. No maintainer scripts.
- **Signed APT repository** (`stable/main`) generated from the exact `.deb`, with
  `InRelease` and `Release.gpg` signed by a dedicated Ed25519 key and clients
  required to use a `signed-by=` scoped keyring.
- **Product site** rendered from the release metadata with install, update,
  removal, compatibility, troubleshooting, trust and support sections.
- **CI**: PR validation (typecheck, tests, package build and verification,
  ephemeral-key signed repository, site render, secret scan) with no deploy
  permissions; publication only from a `v<version>` tag or an explicit dispatch of
  an existing tag.