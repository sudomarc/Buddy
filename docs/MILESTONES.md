# BUDDY Delivery Milestones

A milestone is complete only when end-to-end behavior and acceptance checks pass. Contracts alone do not count as working OS control.

## M0 — Core contracts and safety (IN PROGRESS)
- [x] Provider contract and OpenAI-compatible adapter (VERIFIED).
- [x] Bounded agent/tool loop and default-deny permissions (VERIFIED).
- [x] User-scoped memory contract and in-memory prototype (VERIFIED).
- [x] Computer-control contract and validated tool definitions (VERIFIED).
- [x] General tool argument JSON Schema validation (VERIFIED).
- [ ] Durable encrypted memory implementation (NOT STARTED).
- [ ] Secure API-key storage (NOT STARTED).

Acceptance: core typecheck/tests pass; computer tools are sensitive and cannot run under the default-deny policy.

## M1 — Desktop foundation (NOT STARTED)
- [ ] Desktop shell, chat and session history.
- [ ] Provider setup, model discovery and secure credential entry.
- [ ] Memory inspection/edit/delete UI.
- [ ] Permission settings, activity log, cancellation and global stop.
- [ ] OS permission onboarding.

Acceptance: user can configure a supported model, chat, inspect memory and manage permissions in the desktop app.

## M2 — Native Computer Use (IN PROGRESS)
- [x] Native screen capture on Linux X11 (VERIFIED).
- [ ] Image transport to vision-capable models and provider capability checks (NOT STARTED).
- [x] Pointer movement, click/double-click, drag and scroll on Linux X11 (VERIFIED).
- [x] Keyboard typing and shortcuts on Linux X11 (VERIFIED).
- [x] Window enumeration and focus on Linux X11 (VERIFIED).
- [x] Display/window bounds validation, cancellation and emergency stop on Linux X11 (VERIFIED).
- [ ] OS permission/consent checks on platforms that expose them (NOT STARTED).
- [x] Controlled native integration tests on Linux X11 (VERIFIED).
- [ ] Native macOS and Windows adapters (NOT STARTED).

Acceptance: in a controlled desktop session, Buddy can see the screen, operate the pointer/keyboard/windows and verify visible results. A mocked controller does not satisfy this milestone. The X11 host satisfies the input/window/capture transport checks, but the milestone remains in progress until screenshots reach a vision-capable model and the remaining platforms exist.

## M3 — Autonomous desktop workflows (NOT STARTED)
- [ ] Browser and scoped filesystem integrations.
- [ ] Plan/act/observe/verify loop.
- [ ] Recovery from interrupted actions and stale windows.
- [ ] Sensitive/destructive action confirmation UX.
- [ ] Local scheduler and restart recovery.

Acceptance: defined multi-step workflows complete with audit trail, cancellation and enforced permissions.

## M4 — Mobile companion (NOT STARTED)
- [ ] Mobile chat and memory controls.
- [ ] Voice and supported native actions.
- [ ] Secure desktop pairing and mobile-to-desktop delegation.
- [ ] Optional encrypted synchronization design.

Acceptance: mobile operates independently for supported features and securely delegates to a reachable paired desktop.

## M5 — Hardening and distribution (NOT STARTED)
- [ ] Native security review and threat model.
- [ ] Cross-platform compatibility matrix.
- [ ] Installer signing, updates and recovery.
- [ ] Accessibility, performance and reliability tests.
- [ ] Release documentation and support process.

Acceptance: documented release gates pass on every platform declared supported.
