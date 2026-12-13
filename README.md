# BUDDY

**Your AI. Your Models. Your Rules.**

BUDDY is a personal AI agent designed around Bring Your Own Key (BYOK), interchangeable model providers, user-controlled memory, and permissioned local tools. It is an independent project and is not part of CHAD.

## Project status

This repository currently contains the first TypeScript core slice:

- provider contracts and an OpenAI-compatible HTTP adapter;
- a provider-neutral agent tool loop;
- explicit tool permission decisions;
- a memory-store contract and in-memory implementation for tests/prototyping.

This is not yet a complete desktop or mobile application. Durable encrypted memory, secure API-key storage, UI, platform integrations, and additional provider adapters remain future work.

## Requirements

- Node.js 22 or newer
- npm 10 or newer

## Commands

```bash
npm install
npm run typecheck
npm test
```

`npm test` compiles the core and runs its Node.js test suite.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Confirmed decisions and proposals](docs/DECISIONS.md)
- [Roadmap](docs/ROADMAP.md)
- [Engineering rules](AGENTS.md)

## Security note

Do not put real API keys in source files, test fixtures, logs, or committed environment files. The adapter accepts a key at runtime; this initial slice does not implement secure credential persistence.
