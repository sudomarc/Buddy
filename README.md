# BUDDY

**Your AI. Your Models. Your Rules.**

BUDDY is an independent personal AI agent built around Bring Your Own Key (BYOK), interchangeable model providers, user-controlled memory and permissioned local tools. It is not part of CHAD.

## Current project status

The TypeScript core currently includes provider contracts, an OpenAI-compatible adapter, a bounded agent/tool loop, default-deny permissions, strict JSON Schema validation at the executable tool boundary, a volatile memory prototype, and a ComputerController contract with validated computer-use tool definitions.

The computer-control contract covers screen capture, pointer movement, clicks, drag, scroll, keyboard entry and window focus/listing. It does not yet control a real OS desktop: native Windows/macOS/Linux drivers, desktop UI, vision transport, durable memory and secure credential storage remain future work.

## Requirements

- Node.js 22 or newer
- npm 10 or newer

## Commands

- Install: npm install
- Typecheck: npm run typecheck
- Tests: npm test

## Documentation

- Architecture: docs/ARCHITECTURE.md
- Decisions: docs/DECISIONS.md
- Roadmap: docs/ROADMAP.md
- Delivery milestones: docs/MILESTONES.md
- Engineering rules: AGENTS.md

## Security

Never commit API keys, tokens, personal data or real user data. Tool schemas are compiled when a tool is registered, and model-generated arguments are validated before a handler can run. Computer tools are sensitive and default to deny. Native host implementations must enforce OS permissions, cancellation and an emergency stop.
