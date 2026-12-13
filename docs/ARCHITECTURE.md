# Architecture — initial core slice

## Current boundaries

- providers: provider contract plus an OpenAI-compatible HTTP adapter.
- agent: bounded model/tool loop. Tool calls are dispatched through the registry and permission policy.
- tools: tool metadata, risk classification and registry.
- security: explicit allow/ask/deny permission decisions.
- memory: user-scoped contract and volatile in-memory reference implementation.
- computer: typed desktop-control contract and validated tool registration for screenshots, pointer, mouse, keyboard and window operations.

## Computer Engine boundary

ComputerController is the platform boundary. A desktop host must implement it using native OS APIs and return real screen captures and window metadata. The core package does not simulate input and does not contain a working OS-specific driver yet.

The initial tool adapter exposes screen capture (full screen or region), pointer movement, left/middle/right clicks and double-click, drag, scroll, literal text entry, bounded key chords, window listing and window focus.

All computer tools are classified as sensitive. The permission policy defaults to deny, so no computer action runs until the user explicitly grants the relevant tool permission. Arguments are validated before dispatch. A native host must additionally enforce OS permission state, actual display/window bounds, cancellation and a visible emergency stop.

Screen captures contain image bytes, but the provider message contract currently supports text only. Vision transport and model capability checks must be implemented before screenshots can be sent to a model for visual reasoning. Returning screenshot bytes from a tool is not end-to-end computer vision.

## Deliberate limitations

- The OpenAI-compatible adapter is one compatibility protocol, not universal support for every vendor. Native Anthropic and Google adapters are not implemented yet.
- Model pricing is not inferred from model identifiers.
- Memory is volatile in this slice, not persistent or encrypted.
- API keys are supplied to the adapter at construction time; secure OS credential storage is not implemented.
- Computer tool arguments have specific validation, but general JSON Schema validation remains required for arbitrary side-effecting tools.
- Confirmation-required actions stop the agent. A confirmation UI/approval callback is not implemented yet.
- No desktop or mobile UI exists yet.
- No native computer-control driver exists yet; cursor, keyboard, mouse, screenshot and window actions are contracts awaiting platform implementations.

## Next architecture work

1. Add general JSON Schema validation.
2. Add secure credential storage behind a platform-neutral interface.
3. Add durable local memory storage and a migration strategy.
4. Add provider capability declarations, vision transport and provider-specific adapters.
5. Implement native desktop ComputerController adapters and emergency stop.
6. Connect a mobile client after the desktop host boundary is reliable.
