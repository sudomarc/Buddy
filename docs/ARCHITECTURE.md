# Architecture — initial core slice

## Current boundaries

- `providers`: provider contract plus an OpenAI-compatible HTTP adapter.
- `agent`: bounded model/tool loop. Tool calls are dispatched only through the registry and permission policy.
- `tools`: tool metadata, risk classification and registry.
- `security`: explicit allow/ask/deny permission decisions.
- `memory`: user-scoped memory contract and volatile in-memory reference implementation.

## Deliberate limitations

- The OpenAI-compatible adapter is one compatibility protocol, not universal support for every vendor. Native Anthropic and Google adapters are not implemented yet.
- The model catalog only reports identifiers and does not infer whether a model is free or paid.
- Memory is volatile in this slice. It is not persistent or encrypted.
- API keys are supplied to the adapter at construction time. Secure OS credential storage is not implemented.
- Tool argument JSON parsing is implemented, but tool-specific schema validation remains a required next step before tools with real side effects are added.
- The agent stops on a confirmation-required action. Destructive and financial-risk actions always require explicit confirmation in this slice; a confirmation UI/approval callback is not implemented yet.
- No desktop or mobile UI exists yet.

## Next architecture work

1. Add JSON Schema validation for tool arguments.
2. Add secure credential storage behind a platform-neutral interface.
3. Add durable local memory storage and a migration strategy.
4. Add provider capability declarations and provider-specific adapters.
5. Add a desktop host boundary for OS operations, then connect a mobile client.
