# Security policy

## Reporting a vulnerability

Do not open a public issue for a vulnerability. Use GitHub's private vulnerability
reporting for this repository:

https://github.com/sudomarc/Buddy/security/advisories/new

Include the affected version or commit, the platform, reproduction steps, and the
impact you believe is possible. Avoid including real API keys, personal data, or
third-party data in the report. If a credential may have leaked, revoke it with the
provider first.

There is no bug bounty or guaranteed response time. Reports are handled on a
best-effort basis by the repository maintainer.

## Scope

BUDDY is an agent that can execute tools and, when a native host is wired in,
control a desktop. High-value areas include:

- bypassing the default-deny permission policy or tool confirmation boundary;
- executing tool arguments that fail schema validation;
- escaping the X11 display/window bounds checks or the latching emergency stop;
- exposing provider credentials through logs, diagnostics, errors, or package files;
- tampering with release artifacts, APT metadata, or signing keys.

## Release trust

- Debian packages are built by the release workflow from a tagged commit.
- The APT repository is signed; clients must use a scoped `signed-by=` keyring.
- The public key and fingerprint are published with the repository metadata and
  committed to the repository at `packaging/apt/buddy-archive-key.asc`.
- The private key and its passphrase live only in the maintainer's offline GPG
  home and in protected CI secrets. See `docs/RELEASING.md`.

The project does not claim that an APT repository is live until the release workflow
has published signed metadata and a client has verified a candidate package.
