# BUDDY Delivery Milestones

A milestone is complete only when end-to-end behavior and acceptance checks pass. Contracts alone do not count as working OS control.

## M0 — Core contracts and safety (IN PROGRESS)
- [x] Provider contract and OpenAI-compatible adapter (VERIFIED).
- [x] Bounded agent/tool loop and default-deny permissions (VERIFIED).
- [x] User-scoped memory contract and in-memory prototype (VERIFIED).
- [x] Computer-control contract and validated tool definitions (VERIFIED).
- [x] General tool argument JSON Schema validation (VERIFIED).
- [x] Server-sent-event streaming with a non-streaming fallback, and agent progress events (VERIFIED).
- [x] Durable encrypted memory implementation (VERIFIED).
- [x] Secure API-key storage (VERIFIED: OS keychain with file fallback).

Acceptance: core typecheck/tests pass; computer tools are sensitive and cannot run under the default-deny policy.

## M1 — Desktop foundation (IN PROGRESS)
- [x] Terminal interface with a line editor, streamed replies, a conversational loop and slash commands (VERIFIED).
- [x] Provider setup, model discovery and hidden credential entry in the terminal interface, with non-interactive equivalents (VERIFIED).
- [x] Desktop shell, chat and session history (VERIFIED).
- [x] Memory inspection/edit/delete UI (VERIFIED).
- [ ] Permission settings, activity log, cancellation and global stop (PARTIAL: a running terminal turn can be cancelled; there is no global stop yet).
- [ ] OS permission onboarding (NOT STARTED).
- [x] OS keychain credential storage (VERIFIED).

Acceptance: user can configure a supported model, chat, inspect memory and manage permissions in the desktop app. The terminal interface satisfies the configuration and chat part of this acceptance criterion.

## M2 — Native Computer Use (IN PROGRESS)
- [x] Native screen capture on Linux X11 (VERIFIED).
- [x] Image transport to vision-capable models and provider capability checks (VERIFIED).
- [x] Pointer movement, click/double-click, drag and scroll on Linux X11 (VERIFIED).
- [x] Keyboard typing and shortcuts on Linux X11 (VERIFIED).
- [x] Window enumeration and focus on Linux X11 (VERIFIED).
- [x] Display/window bounds validation, cancellation and emergency stop on Linux X11 (VERIFIED).
- [ ] OS permission/consent checks on platforms that expose them (NOT STARTED).
- [x] Controlled native integration tests on Linux X11 (VERIFIED).
- [ ] Native macOS and Windows adapters (OUT OF SCOPE: Linux-only product).
- [ ] Wayland native computer adapter (NOT VERIFIED; build only).

Acceptance: in a controlled desktop session, Buddy can see the screen, operate the pointer/keyboard/windows and verify visible results. A mocked controller does not satisfy this milestone. The X11 host satisfies the input/window/capture transport checks, but the milestone remains in progress until screenshots reach a vision-capable model and the remaining platforms exist.

## M3 — Autonomous desktop workflows (IN PROGRESS)
- [x] Browser and scoped filesystem integrations (VERIFIED).
- [x] Plan/act/observe/verify loop (VERIFIED).
- [ ] Recovery from interrupted actions and stale windows (NOT STARTED).
- [ ] Sensitive/destructive action confirmation UX (NOT STARTED).
- [ ] Local scheduler and restart recovery (NOT STARTED).

Acceptance: defined multi-step workflows complete with audit trail, cancellation and enforced permissions.

## M4 — Mobile companion (NOT STARTED)
- [ ] Mobile chat and memory controls.
- [ ] Voice and supported native actions.
- [ ] Secure desktop pairing and mobile-to-desktop delegation.
- [ ] Optional encrypted synchronization design.

Acceptance: mobile operates independently for supported features and securely delegates to a reachable paired desktop.

## M5 — Hardening and distribution (IN PROGRESS)
- [x] Self-contained BUDDY CLI with version/help/doctor/demo/models/providers/auth/run and tests (VERIFIED LOCALLY).
- [x] Interactive terminal interface with provider, model and credential management, covered by a pseudo-terminal test (VERIFIED LOCALLY).
- [x] Debian amd64 package with metadata, man page, completion, copyright, and no maintainer scripts (VERIFIED LOCALLY).
- [x] Signed APT repository generator with `InRelease`, `Release.gpg`, isolated APT install test, and tamper rejection (VERIFIED LOCALLY WITH EPHEMERAL KEY).
- [x] Product site generated from release metadata with install/update/uninstall/compatibility/troubleshooting content (VERIFIED AND DEPLOYED).
- [x] PR CI builds and validates packages and site without publishing; tag/manual workflow publishes only with protected signing secrets (VERIFIED: 0.1.0 and 0.1.1 published).
- [x] Production signing key and protected environment secrets configured (VERIFIED).
- [x] GitHub Pages deployment and public APT repository verified (VERIFIED: candidate 0.1.1 over HTTPS, signatures good).
- [ ] Clean Debian/Ubuntu container install, upgrade, remove, and purge tests for each advertised architecture (NOT STARTED).
- [ ] arm64 package built and tested (NOT STARTED).
- [ ] Native security review and threat model (NOT STARTED).
- [ ] Cross-platform compatibility matrix (NOT STARTED).
- [ ] Installer signing, updates and recovery for the desktop app (NOT STARTED).
- [ ] Accessibility, performance and reliability tests (NOT STARTED).

Acceptance: documented release gates pass on every platform declared supported. The CLI/APT slice satisfies local build, metadata, signature, tamper, and site checks but remains in progress until a signed public release is deployed and clean install journeys are verified.


## GitHub execution queue

The checkboxes above describe verified product work. The linked issues carry the detailed acceptance checklists; a contract or stub does not satisfy them.

| Milestone | GitHub issue | Deliverable |
|---|---:|---|
| M0 | [#3](https://github.com/sudomarc/Buddy/issues/3) | OS-backed credential vault and safe migration |
| M0 | [#2](https://github.com/sudomarc/Buddy/issues/2) | Durable encrypted, user-scoped memory |
| M0 | [#19](https://github.com/sudomarc/Buddy/issues/19) | Native provider adapters and capability discovery |
| M1 | [#4](https://github.com/sudomarc/Buddy/issues/4) | Usable desktop application |
| M2 | [#5](https://github.com/sudomarc/Buddy/issues/5) | Vision transport and end-to-end native computer-use loop |
| M2 | [#16](https://github.com/sudomarc/Buddy/issues/16) | Wayland/Windows/macOS adapters (closed: Linux-only scope) |
| M3 | [#14](https://github.com/sudomarc/Buddy/issues/14) | Permission-scoped browser and filesystem tools |
| M3 | [#15](https://github.com/sudomarc/Buddy/issues/15) | Autonomous planning, verification and recovery |
| M4 | [#17](https://github.com/sudomarc/Buddy/issues/17) | Secure mobile companion |
| M5 | [#18](https://github.com/sudomarc/Buddy/issues/18) | Release hardening and platform verification |

Suggested dependency order: complete #3 before #2; #19 can proceed in parallel with M0 and should be ready for provider-dependent desktop work; #2 + #3 unblock #4; #5 builds on the existing X11 host and its own vision/image contract (it does not depend on #19); #14 can proceed independently; #4 + #5 + #14 unblock #15; #5 unblocks #16; #4 + #15 unblock #17; complete #18 after shipped surfaces stabilize. Re-check live issue dependencies before each task.

Issue checklist items and roadmap boxes may be checked only after implementation and the stated verification actually pass. Never close an issue because work is planned, a PR is open, or a test was skipped.
