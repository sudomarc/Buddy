import { CLI_VERSION } from "./version.js";

export function writeOut(text: string): void {
  process.stdout.write(text.endsWith("\n") ? text : `${text}\n`);
}

export function writeErr(text: string): void {
  process.stderr.write(text.endsWith("\n") ? text : `${text}\n`);
}

export function generalHelp(): string {
  return `BUDDY ${CLI_VERSION} — a personal AI agent that runs on your machine.

Usage:
  buddy <command> [options]

Commands:
  run       Send a prompt to an OpenAI-compatible provider
  models    List models exposed by a provider
  doctor    Check the local runtime and optional desktop capabilities
  demo      Run a deterministic local agent loop (no network, no API key)
  version   Print the BUDDY version
  help      Show this help

Common options:
  -h, --help       Show help for a command
  -v, --version    Print the BUDDY version

Credentials:
  Provider API keys are read from an environment variable at runtime. They are
  never written to disk, printed, or included in diagnostics.

Run 'buddy <command> --help' for command-specific options.`;
}

export function runHelp(): string {
  return `Usage:
  buddy run --base-url <url> --model <id> [options] <prompt>

Sends a single prompt through the BUDDY agent loop to an OpenAI-compatible
chat-completions endpoint. The agent may call the built-in read-only get_time
tool; all other tools are unavailable in this release.

Options:
  --base-url <url>       Provider base URL (required), e.g. https://api.openai.com/v1
  --model <id>           Model identifier (required)
  --system <text>        Optional system message
  --api-key-env <name>   Environment variable holding the API key (default: BUDDY_API_KEY)
  --max-steps <n>        Maximum agent steps, 1-32 (default: 8)
  --json                 Print a JSON result
  -h, --help             Show this help

Examples:
  BUDDY_API_KEY=... buddy run --base-url https://api.openai.com/v1 --model gpt-4o-mini "Summarize this project"
  buddy run --base-url http://127.0.0.1:11434/v1 --model llama3 "What time is it?"`;
}

export function modelsHelp(): string {
  return `Usage:
  buddy models --base-url <url> [options]

Lists models exposed by an OpenAI-compatible provider.

Options:
  --base-url <url>       Provider base URL (required)
  --api-key-env <name>   Environment variable holding the API key (default: BUDDY_API_KEY)
  --json                 Print a JSON array
  -h, --help             Show this help`;
}

export function doctorHelp(): string {
  return `Usage:
  buddy doctor [--json]

Checks the embedded Node runtime, the operating system, provider credential
presence, and optional Linux X11 desktop-control dependencies. It never prints
credential values and does not change the system.`;
}

export function demoHelp(): string {
  return `Usage:
  buddy demo

Runs the agent/tool loop with a deterministic local provider and the built-in
get_time tool. It makes no network requests and needs no API key.`;
}
