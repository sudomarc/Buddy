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

## Milestone 2 — Native Computer Use (NOT STARTED)

- [ ] Real screen capture on the first supported desktop OS.
- [ ] Pointer movement, clicks, double-click, drag and scroll.
- [ ] Keyboard typing and shortcuts.
- [ ] Window enumeration and focus control.
- [ ] Display/window bounds, cancellation and visible emergency stop.
- [ ] Vision-capable provider message types and image transport.
- [ ] Screenshot-to-model visual reasoning and model-generated action loops.
- [ ] Controlled desktop integration tests.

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

## Milestone 5 — Hardening and distribution (NOT STARTED)

- [ ] Security review of native computer-control boundaries.
- [ ] Cross-platform test matrix.
- [ ] Installer, signing and update strategy.
- [ ] Performance, accessibility and reliability testing.
