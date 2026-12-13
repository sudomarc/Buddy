# Architecture — initial core slice

## Current boundaries

- providers: provider contract plus an OpenAI-compatible HTTP adapter.
- agent: bounded model/tool loop. Tool calls are dispatched through the registry and permission policy.
- tools: tool metadata, risk classification, registry and strict JSON Schema validation at the executable boundary.
- security: explicit allow/ask/deny permission decisions.
- memory: user-scoped contract and volatile in-memory reference implementation.
- computer: typed desktop-control contract and validated tool registration for screenshots, pointer, mouse, keyboard and window operations.

## Computer Engine boundary

ComputerController is the platform boundary. A desktop host must implement it using native OS APIs and return real screen captures and window metadata. The core package does not simulate input and does not contain a working OS-specific driver yet.

The initial tool adapter exposes screen capture (full screen or region), pointer movement, left/middle/right clicks and double-click, drag, scroll, literal text entry, bounded key chords, window listing and window focus.

All computer tools are classified as sensitive. The permission policy defaults to deny, so no computer action runs until the user explicitly grants the relevant tool permission. Arguments are validated against the registered JSON Schema and then by computer-specific checks before dispatch. A native host must additionally enforce OS permission state, actual display/window bounds, cancellation and a visible emergency stop.

Screen captures contain image bytes, but the provider message contract currently supports text only. Vision transport and model capability checks must be implemented before screenshots can be sent to a model for visual reasoning. Returning screenshot bytes from a tool is not end-to-end computer vision.

## Deliberate limitations

- The OpenAI-compatible adapter is one compatibility protocol, not universal support for every vendor. Native Anthropic and Google adapters are not implemented yet.
- Model pricing is not inferred from model identifiers.
- Memory is volatile in this slice, not persistent or encrypted.
- API keys are supplied to the adapter at construction time; secure OS credential storage is not implemented.
- Tool schemas use Ajv's draft-07 dialect with standard format validation. Schemas that are invalid or use unsupported keywords are rejected when a tool is registered.
- Confirmation-required actions stop the agent. A confirmation UI/approval callback is not implemented yet.
- No desktop or mobile UI exists yet.
- No native computer-control driver exists yet; cursor, keyboard, mouse, screenshot and window actions are contracts awaiting platform implementations.

## Tool execution safety

ToolRegistry compiles each tool's declared parameters schema when the tool is registered. Invalid schemas fail registration. The compiled validator runs before every handler invocation, including calls produced by a model or another untrusted caller. Validation errors report schema paths and constraints without including argument values, so rejected input is not copied into logs through exception messages. Tool lookups are exposed as frozen facades and advertised schemas are cloned, so consumers cannot replace the validated handler or risk classification or mutate the executable schema snapshot.

## Next architecture work

1. Add secure credential storage behind a platform-neutral interface.
2. Add durable local memory storage and a migration strategy.
3. Add provider capability declarations, vision transport and provider-specific adapters.
4. Implement native desktop ComputerController adapters and emergency stop.
5. Connect a mobile client after the desktop host boundary is reliable.
