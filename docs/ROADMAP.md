# Roadmap

## Milestone 0 — Core contracts (in progress)

- [x] Provider interface.
- [x] OpenAI-compatible model listing and chat completion.
- [x] Agent tool loop with a bounded number of steps.
- [x] Tool registry and default-deny permission policy.
- [x] User-scoped memory contract and in-memory implementation.
- [x] Automated tests for provider parsing, memory isolation and permission enforcement.
- [ ] Tool argument JSON Schema validation.
- [ ] Durable encrypted memory implementation.
- [ ] Secure API-key storage.

## Milestone 1 — First usable desktop vertical slice

- [ ] Desktop shell and chat interface.
- [ ] Provider settings and secure API-key entry.
- [ ] Model list and model selection.
- [ ] Memory inspection/edit/delete UI.
- [ ] One read-only local tool with enforced permissions.
- [ ] User-visible activity log and cancellation.

## Milestone 2 — Desktop actions

- [ ] Browser integration.
- [ ] File operations in explicitly allowed folders.
- [ ] Confirmation flow for sensitive/destructive actions.
- [ ] Local scheduler and restart recovery.

## Milestone 3 — Mobile

- [ ] Mobile chat and memory controls.
- [ ] Voice and native capabilities where supported.
- [ ] Secure pairing with desktop.
- [ ] Optional synchronization design.
