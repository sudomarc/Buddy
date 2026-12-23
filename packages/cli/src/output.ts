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
  buddy                    Start the interactive terminal interface
  buddy <command> [options]

Commands:
  tui        Start the interactive terminal interface
  auth       Store, list and remove provider credentials
  providers  List the providers you can use
  models     List models exposed by a provider
  local-ai   Install and manage the optional local model
  analyze    Read-only report on this computer, with proposals
  daemon     Presence daemon: install, start, stop, uninstall
  status     Daemon state, last activity, next brief
  brief      Generate your morning brief now
  journal    Read Buddy's action journal
  task       Your local task list (feeds the brief)
  memory     Living personal memory: add, search, correct, forget, export
  voice      Talk to Buddy: status, config, chat, wake, stop
  speak      Say text out loud (or to a .wav file)
  listen     Transcribe microphone or an audio file
  connector  Connected accounts: mail, calendar, tasks, GitHub, messages
  mail       Read mail, draft replies (send only with explicit approval)
  calendar   Upcoming events, free slots, create events
  github     Issues and pull requests on your repositories
  web        Fetch a page as untrusted data, screenshot proof
  shell      Run a shell command with explicit approval, journaled
  mission    Background missions: plan, run, resume, honest report
  companion  Phone companion: pairing, approvals, sync, notifications
  approval   Request a decision from your phone
  initiative Framed initiative: scan, rate, configure check-ins
  run        Send a prompt to an OpenAI-compatible provider
  reset      Factory reset: erase all Buddy state (confirmation required)
  doctor     Check the local runtime and optional desktop capabilities
  demo       Run a deterministic local agent loop (no network, no API key)
  version    Print the BUDDY version
  help       Show this help

Common options:
  -h, --help       Show help for a command
  -v, --version    Print the BUDDY version

Credentials:
  Store a provider key once with 'buddy auth login'. Keys are written to an
  owner-only file under ~/.config/buddy and are never printed. A saved key
  takes precedence over an environment variable for the same provider.

Inside the terminal interface:
  /connect     Choose a provider and enter its API key
  /models      Choose a model from the active provider
  /provider    Switch provider        /model <id>  Set the model
  /key         Show the active credential     /session  Show session details
  /clear       Clear the conversation  /quit      Leave BUDDY

Run 'buddy <command> --help' for command-specific options.`;
}

export function tuiHelp(): string {
  return `Usage:
  buddy tui

Starts the interactive terminal interface: a conversational agent loop with
provider, model and credential management.

Commands inside the interface:
  /connect [provider]   Choose a provider and enter its API key
  /providers             List providers and their credential state
  /models                Choose a model from the active provider
  /model <id>            Set the model directly
  /provider <id>         Switch to another provider
  /key                   Show which credential is active (never the key)
  /session               Show the session details
  /clear                 Clear the conversation
  /local-ai              Install and manage the local llama.cpp model
  /help                  Show the command list
  /quit                  Leave BUDDY

Keys:
  enter submit · ↑/↓ history · ctrl+c cancel or exit · ctrl+d exit`;
}

export function authHelp(): string {
  return `Usage:
  buddy auth login [provider] [options]
  buddy auth list [--json]
  buddy auth logout [provider] [--json]

Stores provider API keys in an owner-only file under ~/.config/buddy
(override the location with BUDDY_CONFIG_DIR). The key itself is never
printed again; listings show only a short sha256 fingerprint.

Actions:
  login     Store a credential for a provider
  list      Show stored credentials and environment connections
  logout    Remove a stored credential

Options:
  --provider <id>    Provider to use (otherwise an interactive picker)
  --base-url <url>   Override the provider endpoint
  --key-stdin        Read the key from standard input (for scripts)
  --json             Print JSON
  -h, --help         Show this help

Examples:
  buddy auth login nvidia   Store your NVIDIA key (or set NVIDIA_API_KEY)`;
}

export function providersHelp(): string {
  return `Usage:
  buddy providers

Lists the providers BUDDY can talk to, NVIDIA included
(https://integrate.api.nvidia.com/v1, key from the OS keyring or the
NVIDIA_API_KEY environment variable, default model
nvidia/nemotron-3.5-super-vl-120b-a12b).`;
}

export function resetHelp(): string {
  return `Usage:
  buddy reset [--dry-run] [--yes] [--keep-local-ai]

Réinitialisation d'usine : supprime tout l'état de Buddy — configuration,
mémoire, journal, missions, connecteurs et consentements, voix, appareils
appairés, autonomie, service daemon, données CLI et credentials du coffre
du système quand il est accessible. Le paquet installé n'est pas touché et
aucun fichier hors des dossiers Buddy n'est supprimé.

Sans --yes, Buddy affiche le plan exact et demande de taper RESET.
  --dry-run        Liste exactement ce qui serait supprimé, sans rien toucher
  --yes            Confirme sans question (scripts)
  --keep-local-ai  Garde le modèle IA locale téléchargé (plusieurs Go) ;
                   par défaut il est supprimé aussi`;
}

export function runHelp(): string {
  return `Usage:
  buddy run [--base-url <url>] [--model <id>] [options] <prompt>

Sends a single prompt through the BUDDY agent loop. Without --base-url the
configured provider and model are used. The agent may call the built-in
read-only get_time tool; all other tools are unavailable in this release.

Options:
  --base-url <url>       Override the provider endpoint
  --provider <id>        Use a specific provider
  --model <id>           Model identifier (default: the configured model)
  --system <text>        Optional system message
  --api-key-env <name>   Environment variable holding the API key; it wins
                         over the stored credential
  --max-steps <n>        Maximum agent steps, 1-32 (default: 8)
  --json                 Print a JSON result
  -h, --help             Show this help

Examples:
  BUDDY_API_KEY=... buddy run --base-url https://api.openai.com/v1 --model gpt-4o-mini "Summarize this project"
  buddy auth login openai && buddy run "What time is it?"
  buddy run --base-url http://127.0.0.1:11434/v1 --model llama3 "What time is it?"`;
}

export function modelsHelp(): string {
  return `Usage:
  buddy models [--base-url <url>] [--provider <id>] [options]

Lists models exposed by an OpenAI-compatible provider. Without --base-url the
configured provider is used.

Options:
  --base-url <url>       Override the provider endpoint
  --provider <id>        Use a specific provider
  --api-key-env <name>   Environment variable holding the API key
  --json                 Print a JSON array
  -h, --help             Show this help`;
}

export function doctorHelp(): string {
  return `Usage:
  buddy doctor [--json]

Checks the embedded Node runtime, the operating system, the configured
provider and its credential, the permissions of the credential file, and
optional Linux X11 desktop-control dependencies. It never prints credential
values and does not change the system.`;
}

export function analyzeHelp(): string {
  return `Usage:
  buddy analyze [--json]

Reads this computer's state — disk, memory, load, failed user services,
Git repositories with uncommitted changes, top processes and largest home
entries — and prints findings with suggested actions. It is read-only:
analyze never changes, deletes or restarts anything. Proposals are for you
to approve and run yourself, or to hand to BUDDY explicitly.

Options:
  --json        Print the snapshot and proposals as JSON
  -h, --help    Show this help`;
}

export function demoHelp(): string {
  return `Usage:
  buddy demo

Runs the agent/tool loop with a deterministic local provider and the built-in
get_time tool. It makes no network requests and needs no API key.`;
}

export function localAiHelp(): string {
  return [
    "Usage:",
    "  buddy local-ai setup",
    "  buddy local-ai status",
    "  buddy local-ai start",
    "  buddy local-ai stop",
    "",
    "Installs the CPU llama.cpp runtime and the Qwen3-VL 2B GGUF model in the",
    "user data directory, configures the local OpenAI-compatible provider and",
    "starts it on 127.0.0.1:9931. Downloads are SHA-256 verified.",
    "",
    "Actions:",
    "  setup   Download, verify, configure and start the local model",
    "  status  Show the local runtime and model state",
    "  start   Start the installed local model server",
    "  stop    Stop only the server process managed by BUDDY",
  ].join("\n");
}

export function presenceHelp(): string {
  return `Usage:
  buddy daemon install --yes [--brief-time HH:MM]
  buddy daemon start | stop | restart | uninstall
  buddy status [--json]
  buddy brief
  buddy journal [--limit N]
  buddy task add <title> | list | done <id>
  buddy autonomy off

Presence: Buddy runs in the background (systemd user service when
available, supervised process otherwise), keeps a readable journal of
its actions, and prepares your morning brief at the configured time
(default 07:30). Installing asks for one clear consent (--yes);
'buddy daemon uninstall' or 'buddy autonomy off' revokes it in one
command and keeps the journal.`;
}

export function memoryHelp(): string {
  return `Usage:
  buddy memory add [--category fact|preference|goal|project|decision|person] [--about Name] <text>
  buddy memory list [--category X] | search <query> | profile
  buddy memory correct <id> <new text>
  buddy memory forget <id-or-query>
  buddy memory export [file] | import <file>
  buddy remember <text>   buddy forget <id-or-query>

Durable memory, encrypted at rest, stored on your machine, visible and
editable. Search ranks by relevance. Only memories relevant to a prompt
enter the model context, never the whole memory.`;
}

export function voiceHelp(): string {
  return `Usage:
  buddy voice status | config [--lang fr] [--voice alloy] [--speed 1] [--wake buddy]
  buddy voice chat [--turns N] [--seconds S] [--file audio.wav]
  buddy voice wake [--file audio.wav] [--seconds S]
  buddy voice stop
  buddy speak [--out file.wav] [--no-play] <text>
  buddy listen [--seconds S] [--file audio.wav]

French first. Local engines (whisper.cpp, piper, espeak-ng) are used
when already installed; otherwise your configured provider's audio
endpoints (BYOK). Local voice models are never downloaded without your
explicit consent. The microphone indicator is shown while listening,
and 'buddy voice stop' interrupts Buddy while speaking.`;
}

export function connectorHelp(): string {
  return `Usage:
  buddy connector list
  buddy connector connect <mail|calendar|tasks|github|messages> --yes [--base-url URL] [--token-env NAME]
  buddy connector disconnect <id>
  buddy mail list [--max N] | draft --to A --subject S --body B | send-draft <id> --yes
  buddy calendar list | slot [--minutes N] | add --title T --start ISO --end ISO
  buddy tasks-remote list
  buddy github issues <owner/repo> | pr --repo owner/repo --title T --head branch [--base main] [--body B]
  buddy web fetch <url> | shot <url> --out file.png
  buddy shell --yes <command>

Each connector needs its own consent and can be revoked individually.
Tokens live in the vault and are never printed. Mail is drafted, never
sent, unless you explicitly approve sending that draft. External
content is treated as untrusted data, never as instructions.`;
}

export function missionHelp(): string {
  return `Usage:
  buddy mission plan "<goal>" [--step "shell:<cmd>"] [--step "prompt:<text>"]
                              [--step brief] [--step analyze] [--step "memory:<query>"]
                              [--sequential] [--budget-minutes N] [--budget-steps N]
  buddy mission list | show <id> | report <id>
  buddy mission run <id> [--background]
  buddy mission resume <id>

Steps, dependencies and success criteria are written before running.
Independent steps run in parallel, state is checkpointed after every
batch, a blocker is journaled and the rest continues, budgets stop the
mission cleanly, and the final report is verified/failed/blocked with
proofs — never claims.`;
}

export function companionHelp(): string {
  return `Usage:
  buddy companion pair
  buddy companion serve [--port 9940] [--host 127.0.0.1] [--cert cert.pem --key key.pem]
  buddy companion devices | revoke <device-id>
  buddy approval request "<action>" | list
  buddy companion notify <result|decision|alert> <text>

Installable low-data web companion for your phone: explicit pairing
code, per-device token hashed at rest and revocable, approvals from
the phone, notifications by type, offline queue synced idempotently,
same tasks/memory/missions as the PC. Use --cert/--key for HTTPS
encryption in transit; plain HTTP is for localhost/LAN only.`;
}

export function initiativeHelp(): string {
  return `Usage:
  buddy initiative scan | list | stats
  buddy initiative rate <id> useful|useless
  buddy initiative config [--checkins 07:30,13:00,19:00] [--quiet 22:30-07:00]
                          [--level less|normal|more] [--avoid topic]
                          [--mode topic=propose|act]

Buddy notices what changed (open tasks, goals, computer, daemon) and
proposes or acts inside your frame: scheduled check-ins, quiet hours
with zero initiatives, per-topic mode, dedupe, and honest measurement
of how many initiatives you judged useful (target at least 2 of 3).`;
}
