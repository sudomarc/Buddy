# BUDDY

**Your AI. Your Models. Your Rules.**

BUDDY is an independent personal AI agent built around Bring Your Own Key (BYOK), interchangeable model providers, user-controlled memory and permissioned local tools. It is not part of CHAD.

## Current project status

BUDDY is being built tier by tier toward a permanent personal agent — presence,
memory, hands and autonomy — with a real proof test required before each tier
is claimed. What exists today, in the published CLI:

- **Agent core**: provider contracts, an OpenAI-compatible adapter with
  server-sent-event streaming, a bounded agent/tool loop that reports progress
  events, default-deny permissions, and strict JSON Schema validation at the
  executable tool boundary.
- **Computer control (Linux X11)**: `@buddy/computer-x11` implements real
  computer control through `xdotool`, `wmctrl` and `scrot`, with a visible
  `yad` control banner and a latching emergency stop. Consent is given once;
  the `autonome` autonomy mode then allows capability tools without per-action
  confirmation, while a hard denylist still blocks catastrophic shell
  commands and every action is journaled. See `docs/COMPUTER_ENGINE.md`.
- **`buddy analyze`**: a read-only report on your computer — disk, memory,
  load, failed user services, Git repositories with uncommitted changes, top
  processes — with suggested actions. It never changes anything itself.
- **Optional local AI**: `buddy local-ai setup` installs a local model
  (llama.cpp + Qwen3-VL) in your user data directory. It is strictly opt-in:
  nothing downloads without an explicit yes, refusing is never re-prompted,
  BUDDY is fully usable with cloud providers instead, and
  `buddy local-ai remove` deletes it. See `docs/LOCAL_AI.md`.
- **Memory**: the core ships an encrypted-at-rest memory store
  (`EncryptedMemoryStore`) alongside the volatile in-memory store used in
  tests. A living personal memory in the CLI is the next tier, not a shipped
  claim yet.
- **Desktop and mobile packages** exist in this repository as shells under
  development; they are not part of the published package. Windows/macOS/
  Wayland computer adapters are likewise present as packages, with X11 the
  proven host today.

`@buddy/cli` provides the installable product surface. `buddy` starts the interactive terminal interface: a conversational agent loop with a line editor, streamed replies, arrow-key provider and model pickers, and hidden API-key entry. The same management is available without a terminal through `buddy auth login|list|logout`, `buddy providers`, `buddy models`, `buddy analyze`, `buddy local-ai` and `buddy run`. On Linux, provider keys are stored through the desktop Secret Service using `secret-tool` (provided by `libsecret-tools`); the keyring must be running and unlocked. New keys are never written to a plaintext credential file; legacy `auth.json` is migration input only. Keys are never printed and are shown only as a short sha256 fingerprint.

The CLI is packaged as a self-contained Linux amd64 Debian package; Node.js 22 is embedded, so Debian 13's Node 20 does not matter. A signed package, APT repository and product site are published from this repository: the current release is available from <https://sudomarc.github.io/Buddy> after adding the repository, and on the [GitHub releases page](https://github.com/sudomarc/Buddy/releases). Every published package is checked in CI to contain the commands the release announces (`buddy analyze`, `buddy daemon install --yes   # presence daemon + morning brief (revocable)
buddy status                 # daemon state, last activity, next brief
buddy brief                  # generate the morning brief now
buddy journal                # readable action journal
buddy memory add "Lives in Conakry"  # living memory, encrypted at rest
buddy memory profile          # everything Buddy remembers, editable
buddy local-ai status`, the exact version). See `docs/RELEASING.md` for the exact procedure and current limits.

## Requirements

- Node.js 22 or newer (development only; the packaged CLI embeds Node)
- npm 10 or newer

## Using BUDDY

```bash
buddy                    # interactive terminal interface
buddy analyze             # read-only report on this computer, with proposals
buddy local-ai setup      # install a local Qwen3-VL model (strictly optional)
buddy local-ai status     # inspect the local runtime
buddy auth login nvidia  # store your NVIDIA key (hidden input; or set NVIDIA_API_KEY)
buddy auth list          # show stored credentials (fingerprints only)
buddy providers          # list the providers you can use
buddy models             # list the models of the active provider
buddy run "what time is it?"
buddy reset --dry-run    # factory reset: show exactly what would be erased
```

NVIDIA is an official provider (`https://integrate.api.nvidia.com/v1`, default model
`nvidia/nemotron-3.5-super-vl-120b-a12b`); a legacy `custom` config pointing at
NVIDIA migrates automatically, model and credential included. Inside the
terminal interface: `/connect` chooses a provider and stores its key,
`/models` chooses a model, `/provider` and `/model` switch directly, `/key`
shows which credential is active, `/session` shows the session, `/clear` resets
the conversation and `/quit` leaves. Without a terminal the same commands are
read one per line from standard input.

## Commands

- Install: npm install
- Typecheck: npm run typecheck
- Tests: npm test
- CLI from source: npm run cli -- --help
- Offline agent demo: npm run cli -- demo
- Native X11 integration tests (real desktop): BUDDY_X11_INTEGRATION=1 npm run test:x11
- Build the self-contained CLI and `.deb`: npm run package:deb
- Verify the package: npm run verify:package
- Verify the shipped CLI contains the announced commands: npm run verify:commands -- <buddy-binary> --expect-version <version>
- Verify a signed APT repository with an ephemeral key: npm run verify:apt
- Render and verify the product site: npm run site:build

## Installing the CLI (under 5 minutes)

The signed repository is live. Add it once, then APT installs and upgrades BUDDY.
On a clean Debian/Ubuntu amd64 machine this is the whole procedure — no Node.js
to install first, the package embeds its runtime:

```bash
sudo install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://sudomarc.github.io/Buddy/apt/KEY.asc \
  | sudo gpg --dearmor --yes -o /etc/apt/keyrings/buddy.gpg
echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/buddy.gpg] https://sudomarc.github.io/Buddy/apt stable main" \
  | sudo tee /etc/apt/sources.list.d/buddy.list
sudo apt update
sudo apt install buddy
buddy --version
buddy analyze
buddy local-ai status
```

Verify the key fingerprint `2C4C835729902B14745540D4615EB88727D1710D` against `packaging/apt/buddy-archive-key.asc` before first use. Direct download of the exact package file and its checksums is documented on the product page; a local `.deb` install does not configure the repository and gets no automatic updates.

Installing from source:

```bash
npm ci
npm run package:deb     # builds a self-contained binary and dist/buddy_<version>_amd64.deb
```

## Documentation

- Architecture: docs/ARCHITECTURE.md
- Local AI installer: docs/LOCAL_AI.md
- Decisions: docs/DECISIONS.md
- Roadmap: docs/ROADMAP.md
- Delivery milestones: docs/MILESTONES.md
- Computer engine: docs/COMPUTER_ENGINE.md
- CLI tools and permission boundaries: docs/CLI_TOOLS.md
- Release and packaging: docs/RELEASING.md
- Security policy: SECURITY.md
- Engineering rules: AGENTS.md

## Security

Never commit API keys, tokens, personal data or real user data. Tool schemas are compiled when a tool is registered, and model-generated arguments are validated before a handler can run. Computer tools are sensitive and default to deny. Native host implementations must enforce OS permissions, cancellation and an emergency stop.

Report vulnerabilities privately through GitHub's security advisory flow; see `SECURITY.md`. Do not open a public issue for a vulnerability.
