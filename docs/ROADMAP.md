# Roadmap

The roadmap separates core contracts from end-to-end desktop automation. A milestone is complete only when its acceptance criteria are implemented and verified; interface contracts alone do not count as working OS control.

## Milestone 0 — Core contracts (IN PROGRESS)

- [x] Provider interface and OpenAI-compatible model/chat adapter (VERIFIED).
- [x] Bounded agent tool loop and default-deny permission policy (VERIFIED).
- [x] User-scoped memory contract and in-memory prototype (VERIFIED).
- [x] Computer-control interface and validated tool definitions (VERIFIED).
- [x] General tool argument JSON Schema validation (VERIFIED).
- [ ] Durable encrypted memory implementation (NOT STARTED).
- [ ] Secure API-key storage (NOT STARTED).

## Milestone 1 — Desktop foundation (NOT STARTED)

- [ ] Desktop shell and chat interface.
- [ ] Provider settings, model discovery and secure API-key entry.
- [ ] Memory inspection/edit/delete UI.
- [ ] User-visible activity log, task cancellation and global stop control.
- [ ] OS permission onboarding and per-tool permission settings.

## Milestone 2 — Native Computer Use (IN PROGRESS)

- [x] Real screen capture on Linux X11 (VERIFIED).
- [ ] Vision-capable provider message types and image transport (NOT STARTED).
- [x] Pointer movement, clicks, double-click, drag and scroll on Linux X11 (VERIFIED).
- [x] Keyboard typing and shortcuts on Linux X11 (VERIFIED).
- [x] Window enumeration and focus control on Linux X11 (VERIFIED).
- [x] Display/window bounds, cancellation and visible emergency stop on Linux X11 (VERIFIED).
- [ ] OS permission/consent checks on platforms that expose them (NOT STARTED).
- [x] Controlled native desktop integration tests on Linux X11 (VERIFIED).
- [ ] Screenshot-to-model visual reasoning and model-generated action loops (NOT STARTED).
- [ ] Native macOS and Windows adapters (NOT STARTED).

## Milestone 3 — Desktop agent workflows (NOT STARTED)

- [ ] Browser and scoped filesystem integrations.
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

- [x] Self-contained CLI surface with version, help, models, doctor, demo and run (VERIFIED LOCALLY).
- [x] Debian amd64 package and signed APT repository generator with tamper checks (VERIFIED LOCALLY WITH EPHEMERAL KEY).
- [x] Product site rendered from release metadata (VERIFIED LOCALLY; NOT DEPLOYED).
- [x] PR validation and tag-only publication workflow (IMPLEMENTED; NOT YET EXECUTED WITH PRODUCTION SECRETS).
- [ ] Production signing key, protected environment, Pages deployment, and public APT repository (NOT STARTED).
- [ ] Clean install/upgrade/remove tests in disposable Debian and Ubuntu environments (NOT STARTED).
- [ ] arm64 package (NOT STARTED).
- [ ] Security review of native computer-control boundaries.
- [ ] Cross-platform test matrix.
- [ ] Installer, signing and update strategy for the desktop app.
- [ ] Performance, accessibility and reliability testing.
