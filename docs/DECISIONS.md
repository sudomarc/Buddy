# Decisions and proposals

## Confirmed product decisions

- Buddy is independent of CHAD.
- Platforms: mobile and desktop.
- BYOK: the user supplies an API key and chooses the model/provider.
- Memory: automatic and user-editable.
- Device access: both connected services and authorized local-device capabilities.
- Execution: primarily local; no dedicated cloud VM is required for the initial release.
- Autonomy: target autonomous execution for permitted tasks, with safeguards for consequential actions.

## Engineering choices made for the first slice (provisional)

- TypeScript core.
- npm workspaces for the initial monorepo.
- Node.js 22+ as the development/test runtime.
- A provider-neutral `ChatProvider` contract.
- An OpenAI-compatible adapter as the first protocol adapter.
- Explicit allow/ask/deny tool permissions; default deny.
- Strict Ajv-backed JSON Schema validation at the ToolRegistry boundary; schemas compile at registration and arguments validate before handler execution.
- The first native ComputerController host targets Linux X11 in a separate `@buddy/computer-x11` package, using `xdotool`, `wmctrl` and `scrot`.
- The shared ComputerController contract includes `stop()`/`reset()`; emergency stop latches until an explicit reset.
- Native control requires a visible, non-focus-stealing `yad` control banner with a Stop button; the adapter fails closed rather than control silently. The embedding app may inject its own indicator.
- The `xmessage` fallback was rejected because it takes keyboard focus and would break typing workflows.
- Wayland-native control is out of scope for the first host; Wayland sessions may opt in to XWayland-only control explicitly.

These are implementation choices for the initial slice, not irreversible product decisions.

## Still open

- Desktop framework and OS bridge implementation.
- Mobile framework and native capability boundaries.
- Durable local database and semantic memory retrieval.
- Secure credential vault implementation on each platform.
- Cross-device pairing and synchronization.
- Native Anthropic and Google provider adapters.
- Model discovery and price metadata strategy.
