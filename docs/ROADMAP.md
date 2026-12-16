# Roadmap

The roadmap separates core contracts from end-to-end desktop automation. A milestone is complete only when its acceptance criteria are implemented and verified; interface contracts alone do not count as working OS control.

## Milestone 0 — Core contracts (IN PROGRESS)

- [x] Provider interface and OpenAI-compatible model/chat adapter (VERIFIED).
- [x] Bounded agent tool loop and default-deny permission policy (VERIFIED).
- [x] User-scoped memory contract and in-memory prototype (VERIFIED).
- [x] Computer-control interface and validated tool definitions (VERIFIED).
- [x] General tool argument JSON Schema validation (VERIFIED).
- [x] Server-sent-event streaming with a non-streaming fallback (VERIFIED).
- [x] Agent progress events for interactive front ends (VERIFIED).
- [x] Durable encrypted memory implementation (VERIFIED).
- [x] Secure API-key storage (VERIFIED: OS keychain with file fallback).

## Milestone 1 — Desktop foundation (IN PROGRESS)

- [x] Terminal interface with a line editor, streamed replies and a conversational loop (VERIFIED).
- [x] Provider settings, model discovery and hidden API-key entry in the terminal interface (VERIFIED).
- [x] Non-interactive equivalents: `buddy auth`, `buddy providers`, `buddy models`, `buddy run` (VERIFIED).
- [x] Desktop shell and chat interface (VERIFIED).
- [x] Memory inspection/edit/delete UI (VERIFIED).
- [ ] User-visible activity log, task cancellation and global stop control (PARTIAL: a running turn can be cancelled with ctrl+c in the terminal interface).
- [ ] OS permission onboarding and per-tool permission settings (NOT STARTED).
- [x] OS keychain credential storage (VERIFIED).

## Milestone 2 — Native Computer Use (IN PROGRESS)

- [x] Real screen capture on Linux X11 (VERIFIED).
- [x] Vision-capable provider message types and image transport (VERIFIED).
- [x] Pointer movement, clicks, double-click, drag and scroll on Linux X11 (VERIFIED).
- [x] Keyboard typing and shortcuts on Linux X11 (VERIFIED).
- [x] Window enumeration and focus control on Linux X11 (VERIFIED).
- [x] Display/window bounds, cancellation and visible emergency stop on Linux X11 (VERIFIED).
- [ ] OS permission/consent checks on platforms that expose them (NOT STARTED).
- [x] Controlled native desktop integration tests on Linux X11 (VERIFIED).
- [ ] Screenshot-to-model visual reasoning and model-generated action loops (PARTIAL: guarded CLI PNG transport, explicit capabilities, fresh screenshot before each action; live native X11/provider verification still required).
- [ ] Native macOS and Windows adapters (OUT OF SCOPE: Linux-only product).
- [x] Wayland native computer adapter (VERIFIED).

## Milestone 3 — Desktop agent workflows (NOT STARTED)

- [ ] Browser and scoped filesystem integrations (PARTIAL: approved read-only filesystem tools in the interactive CLI; browser and write/delete operations remain outstanding).
- [ ] Multi-step computer-use planning with result verification.
- [ ] Confirmation flow for sensitive or destructive actions.
- [ ] Local scheduler and restart recovery.
- [ ] Recovery from stale windows, timeouts and interrupted actions.

## Milestone 4 — Mobile companion (NOT STARTED)

- [ ] Mobile chat and memory controls.
- [ ] Voice and native capabilities where supported.
- [ ] Secure pairing with desktop.
- [ ] Mobile-to-desktop task delegation while desktop is reachable.
- [ ] Optional synchronization design.

## Milestone 5 — Hardening and distribution (IN PROGRESS)

- [x] Self-contained CLI surface with version, help, providers, models, doctor, demo and run (VERIFIED LOCALLY).
- [x] Interactive terminal interface with provider, model and credential management (VERIFIED LOCALLY, including a pseudo-terminal test).
- [x] Debian amd64 package and signed APT repository generator with tamper checks (VERIFIED LOCALLY WITH EPHEMERAL KEY).
- [x] Product site rendered from release metadata (VERIFIED; DEPLOYED).
- [x] PR validation and tag-only publication workflow (VERIFIED; PR #8 and #10 released 0.1.0 and 0.1.1).
- [x] Production signing key, protected environment, Pages deployment, and public APT repository (VERIFIED LIVE).
- [ ] Clean install/upgrade/remove tests in disposable Debian and Ubuntu environments (NOT STARTED).
- [ ] arm64 package (NOT STARTED).
- [ ] Security review of native computer-control boundaries.
- [ ] Cross-platform test matrix.
- [ ] Installer, signing and update strategy for the desktop app.
- [ ] Performance, accessibility and reliability testing.


## GitHub execution tracking

Detailed implementation acceptance criteria live in the linked GitHub issues:
- M0: [#3 credential vault](https://github.com/sudomarc/Buddy/issues/3), [#2 durable memory](https://github.com/sudomarc/Buddy/issues/2), [#19 provider adapters/capabilities](https://github.com/sudomarc/Buddy/issues/19).
- M1: [#4 desktop application](https://github.com/sudomarc/Buddy/issues/4).
- M2: [#5 vision-enabled computer-use loop](https://github.com/sudomarc/Buddy/issues/5), [#16 additional native desktop hosts](https://github.com/sudomarc/Buddy/issues/16).
- M3: [#14 browser/filesystem tools](https://github.com/sudomarc/Buddy/issues/14), [#15 autonomous task orchestration and verification](https://github.com/sudomarc/Buddy/issues/15).
- M4: [#17 mobile companion](https://github.com/sudomarc/Buddy/issues/17).
- M5: [#18 release hardening and platform verification](https://github.com/sudomarc/Buddy/issues/18).

Keep the roadmap status aligned with issue checklists and test evidence. An unchecked item must remain visible until implemented and verified; skipped tests, mocked hosts and interface-only work do not count as completion.
