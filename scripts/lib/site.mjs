
const escapeHtml = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const commandRow = (command, label) => `
  <div class="command-row">
    <code class="command">${escapeHtml(command)}</code>
    <button class="copy" type="button" data-copy="${escapeHtml(command)}">${escapeHtml(label ?? "Copy")}</button>
  </div>`;

const step = (label, command) => `
  <div class="step">
    <span class="step-label">${escapeHtml(label)}</span>
    ${commandRow(command)}
  </div>`;

const card = (title, body) => `
  <article class="card">
    <h3>${escapeHtml(title)}</h3>
    ${body}
  </article>`;

const feature = (title, body) => `
  <article class="card">
    <h3>${escapeHtml(title)}</h3>
    <p class="muted">${escapeHtml(body)}</p>
  </article>`;

/**
 * Renders the product site from the exact release metadata used to build the
 * package. The APT section is only rendered when a signed repository was
 * produced; otherwise the page states that APT setup is unavailable.
 */
export function renderSiteHtml(options) {
  const {
    version,
    arch,
    debFile,
    debSha256,
    debSize,
    aptEnabled,
    aptBaseUrl,
    keyFingerprint,
    canonicalUrl,
    sourceUrl,
    releasesUrl,
  } = options;

  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`Invalid version '${version}'.`);
  }
  if (!/^(amd64|arm64)$/.test(arch)) {
    throw new Error(`Unsupported architecture '${arch}'.`);
  }
  if (aptEnabled) {
    if (!aptBaseUrl || !/^https:\/\//.test(aptBaseUrl)) {
      throw new Error("A signed APT repository requires an HTTPS aptBaseUrl.");
    }
    if (!keyFingerprint || !/^[0-9A-F]{40,64}$/.test(keyFingerprint)) {
      throw new Error("A signed APT repository requires a full public-key fingerprint.");
    }
  }

  const archList = arch;
  const debHref = debFile ? `downloads/${encodeURIComponent(debFile)}` : undefined;
  const debChecksum = debSha256 ?? "";
  const debSizeLabel = debSize ? `${(debSize / 1024 / 1024).toFixed(1)} MiB` : "unknown size";

  const installSection = aptEnabled
    ? `
      <section id="install">
        <div class="section-head">
          <h2>Install with APT</h2>
          <p class="section-copy">Add the signed repository once. APT then installs and upgrades BUDDY like any other system package.</p>
        </div>
        <div class="grid">
          ${card("1. Check your architecture", `
            <p class="muted">This repository publishes <strong>${escapeHtml(archList)}</strong> packages.</p>
            ${commandRow("dpkg --print-architecture")}
          `)}
          ${card("2. Install the repository key", `
            <p class="muted">The key is scoped to this repository with <code>signed-by=</code>; it is not added as a global trust anchor.</p>
            ${step("Create the keyring directory", "sudo install -d -m 0755 /etc/apt/keyrings")}
            ${step("Download and dearmor the public key", `curl -fsSL ${aptBaseUrl}/KEY.asc | sudo gpg --dearmor --yes -o /etc/apt/keyrings/buddy.gpg`)}
            <p class="muted">Published fingerprint: <code>${escapeHtml(keyFingerprint)}</code>. Verify it through a separately trusted channel before first use.</p>
          `)}
          ${card("3. Add the signed source", `
            ${commandRow(`echo "deb [arch=${archList} signed-by=/etc/apt/keyrings/buddy.gpg] ${aptBaseUrl} stable main" | sudo tee /etc/apt/sources.list.d/buddy.list`)}
            <div class="notice">Never use <code>trusted=yes</code>, <code>allow-insecure=yes</code>, or <code>apt-key</code>. If APT reports a signature error, stop and verify the key and repository URL.</div>
          `)}
          ${card("4. Refresh and verify", `
            ${step("Refresh indexes", "sudo apt update")}
            ${step("The Candidate field must show a version", "apt-cache policy buddy")}
          `)}
        </div>
        <div class="panel" style="margin-top:16px">
          <h3>5. Install BUDDY</h3>
          ${commandRow("sudo apt install buddy")}
          ${step("Verify the installed program", "buddy --version")}
        </div>
        <div class="panel" style="margin-top:16px">
          <h3>Direct package download</h3>
          <p class="muted">If you prefer not to configure the repository, install the exact package file. Installing a local <code>.deb</code> does <strong>not</strong> configure the APT repository and does not receive automatic updates.</p>
          ${debFile
            ? `<p><a class="button" href="${escapeHtml(debHref)}">Download ${escapeHtml(debFile)}</a> <span class="muted">${escapeHtml(debSizeLabel)}</span></p>
          <p class="muted">SHA-256: <code>${escapeHtml(debChecksum)}</code></p>
          ${commandRow(`sudo apt install ./${debFile}`)}
          ${step("Verify the installed program", "buddy --version")}`
            : `<p class="muted">No package artifact was published with this release.</p>`}
        </div>
      </section>`
    : `
      <section id="install">
        <div class="section-head">
          <h2>Install from a verified package</h2>
          <p class="section-copy">This build has no signed APT repository yet. Install the package file directly, or build from source.</p>
        </div>
        <div class="panel">
          <div class="notice"><strong>APT repository not enabled.</strong> This site was generated without a production signing key. Do not add an unsigned BUDDY repository, and do not expect <code>apt-cache policy buddy</code> to show a candidate from this project.</div>
          <h3 style="margin-top:20px">1. Check your architecture</h3>
          ${commandRow("dpkg --print-architecture")}
          <p class="muted">This package supports <strong>${escapeHtml(archList)}</strong> only.</p>
          ${
            debFile
              ? `<h3 style="margin-top:20px">2. Download and verify</h3>
          <p><a class="button" href="${escapeHtml(debHref)}">Download ${escapeHtml(debFile)}</a> <span class="muted">${escapeHtml(debSizeLabel)}</span></p>
          <p class="muted">SHA-256: <code>${escapeHtml(debChecksum)}</code></p>
          ${step("Verify the downloaded file", `sha256sum ${debFile}`)}
          <h3 style="margin-top:20px">3. Install</h3>
          ${commandRow(`sudo apt install ./${debFile}`)}
          ${step("Verify the installed program", "buddy --version")}`
              : `<p class="muted">No package artifact was available when this page was generated. Build it with <code>npm run package:deb</code>.</p>`
          }
        </div>
      </section>`;

  const updatesSection = aptEnabled
    ? `
      <section id="updates">
        <div class="section-head">
          <h2>Updates and removal</h2>
          <p class="section-copy">APT upgrades BUDDY through the same signed source.</p>
        </div>
        <div class="grid">
          ${card("Update BUDDY", `${commandRow("sudo apt update && sudo apt upgrade buddy")}<p class="muted">A newer upstream version appears only after a release is published and the indexes are refreshed.</p>`)}
          ${card("Remove BUDDY", `${commandRow("sudo apt remove buddy")}<p class="muted">The CLI stores no provider keys or user data on disk, so removal leaves no BUDDY configuration behind.</p>`)}
        </div>
      </section>`
    : `
      <section id="updates">
        <div class="section-head">
          <h2>Updates and removal</h2>
          <p class="section-copy">A directly installed .deb does not receive automatic updates.</p>
        </div>
        <div class="grid">
          ${card("Update BUDDY", `<p class="muted">Download the newer .deb from the release page, verify its SHA-256, then install it with <code>sudo apt install ./&lt;new-file&gt;.deb</code>. APT replaces the older package.</p>`)}
          ${card("Remove BUDDY", `${commandRow("sudo apt remove buddy")}<p class="muted">The CLI stores no provider keys or user data on disk, so removal leaves no BUDDY configuration behind.</p>`)}
        </div>
      </section>`;


  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#10151b">
  <meta name="description" content="BUDDY is a local-first personal AI agent. Install the command-line interface from a verified Debian package.">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <link rel="icon" href="favicon.svg" type="image/svg+xml">
  <meta property="og:type" content="website">
  <meta property="og:title" content="BUDDY — a personal AI agent that runs on your machine">
  <meta property="og:description" content="A bounded, permissioned agent loop over any OpenAI-compatible provider. Debian package for ${escapeHtml(archList)}.">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <title>BUDDY — a personal AI agent that runs on your machine</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0f1419;
      --panel: #161e26;
      --panel-strong: #1c2732;
      --text: #edf2f7;
      --muted: #a7b3bf;
      --line: #2a3743;
      --accent: #7ee0b8;
      --accent-ink: #0b1712;
      --warning: #f4cc83;
      --radius: 16px;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body { margin: 0; background: radial-gradient(circle at 80% 0%, #1b2c31 0, var(--bg) 44rem); color: var(--text); line-height: 1.6; }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    a:focus-visible, button:focus-visible { outline: 3px solid var(--warning); outline-offset: 3px; }
    .wrap { width: min(1080px, calc(100% - 40px)); margin: 0 auto; }
    .topbar { display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 22px 0; border-bottom: 1px solid var(--line); }
    .brand { color: var(--text); font-weight: 850; letter-spacing: .02em; }
    nav { display: flex; flex-wrap: wrap; gap: 18px; font-size: .92rem; }
    .hero { display: grid; grid-template-columns: 1.15fr .85fr; gap: 44px; align-items: center; padding: 76px 0 58px; }
    .eyebrow { color: var(--muted); font-size: .86rem; }
    h1 { margin: 16px 0; font-size: clamp(2.6rem, 6vw, 4.8rem); line-height: 1.04; letter-spacing: -.055em; }
    h2 { margin: 0; font-size: clamp(1.65rem, 3vw, 2.2rem); letter-spacing: -.04em; }
    h3 { margin: 0 0 8px; }
    .lead { max-width: 620px; color: var(--muted); font-size: 1.12rem; }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 18px; margin-top: 26px; }
    .button { display: inline-flex; align-items: center; justify-content: center; padding: 11px 17px; border-radius: 10px; background: var(--accent); color: var(--accent-ink); font-weight: 800; }
    .panel, .card { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 22px; }
    .hero-panel { background: linear-gradient(145deg, var(--panel-strong), var(--panel)); box-shadow: 0 24px 80px #0005; }
    .version { color: var(--muted); font-size: .82rem; text-transform: uppercase; letter-spacing: .1em; }
    .terminal, .command { overflow-wrap: anywhere; background: #0b1015; border: 1px solid #29343f; border-radius: 11px; padding: 13px; color: #e4edf4; font: .86rem/1.7 ui-monospace, SFMono-Regular, Menlo, monospace; }
    .terminal { margin-top: 16px; }
    .terminal .prompt { color: var(--accent); }
    section { padding: 48px 0; border-top: 1px solid var(--line); }
    .section-head { display: flex; justify-content: space-between; align-items: end; gap: 24px; margin-bottom: 22px; }
    .section-copy, .muted { color: var(--muted); }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
    .step { margin-top: 15px; }
    .step-label { display: block; color: var(--muted); font-size: .84rem; margin-bottom: 7px; }
    .command-row { display: flex; gap: 8px; align-items: stretch; }
    .command-row .command { flex: 1; min-width: 0; }
    .copy { border: 1px solid var(--line); border-radius: 9px; padding: 7px 11px; background: var(--panel-strong); color: var(--text); cursor: pointer; }
    .notice { border-left: 3px solid var(--warning); border-radius: 0 10px 10px 0; background: #292319; color: #f0dfc1; padding: 12px 14px; margin-top: 16px; }
    .requirements { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
    footer { border-top: 1px solid var(--line); padding: 26px 0 42px; color: var(--muted); font-size: .88rem; }
    .footer-links { display: flex; flex-wrap: wrap; gap: 16px; margin-top: 10px; }
    @media (max-width: 760px) {
      .hero { grid-template-columns: 1fr; padding-top: 48px; gap: 24px; }
      .section-head { display: block; }
      .section-copy { margin-top: 10px; }
      .grid, .requirements { grid-template-columns: 1fr; }
    }
    @media (max-width: 460px) {
      .wrap { width: min(100% - 26px, 1080px); }
      nav { gap: 10px; font-size: .82rem; }
      .command-row { display: block; }
      .command-row .copy { margin-top: 7px; }
    }
    @media (prefers-reduced-motion: reduce) {
      html { scroll-behavior: auto; }
      *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header class="topbar">
      <a class="brand" href="#top">BUDDY</a>
      <nav aria-label="Main navigation">
        <a href="#install">Install</a>
        <a href="#updates">Updates</a>
        <a href="#features">Features</a>
        <a href="${escapeHtml(sourceUrl)}">Source</a>
        <a href="${escapeHtml(releasesUrl)}">Releases</a>
      </nav>
    </header>

    <main id="top">
      <section class="hero" style="border-top:0">
        <div>
          <p class="eyebrow">CLI preview · Linux · ${escapeHtml(archList)}</p>
          <h1>A personal AI agent that runs on your machine.</h1>
          <p class="lead">BUDDY connects to any OpenAI-compatible provider, runs a bounded agent loop, validates every tool argument, and denies tools unless you grant permission. This release is the command-line interface.</p>
          <div class="actions">
            <a class="button" href="#install">Install BUDDY</a>
            <a href="${escapeHtml(sourceUrl)}">Inspect the source ↗</a>
          </div>
        </div>
        <aside class="panel hero-panel">
          <div class="version">Current release</div>
          <h2>${escapeHtml(version)}</h2>
          <p class="muted">Self-contained Debian package · ${escapeHtml(archList)}</p>
          <div class="terminal">
            <div><span class="prompt">$</span> buddy --version</div>
            <div>buddy ${escapeHtml(version)}</div>
            <div><span class="prompt">$</span> buddy demo</div>
            <div class="muted">offline agent loop, no API key</div>
          </div>
          <p class="muted">${aptEnabled ? "Signed APT repository available." : "Direct .deb installation. APT repository not enabled."}</p>
        </aside>
      </section>

      ${installSection}
      ${updatesSection}

      <section id="features">
        <div class="section-head">
          <h2>What this release does</h2>
          <p class="section-copy">Real capabilities in the packaged CLI, not planned features.</p>
        </div>
        <div class="requirements">
          ${feature("Provider independence", "Talk to any OpenAI-compatible chat-completions endpoint. The API key is read from an environment variable at runtime and is never written to disk.")}
          ${feature("Bounded, permissioned loop", "The agent stops after a configurable number of steps. Tool arguments are checked against a strict JSON Schema before execution, and the policy denies ungranted tools.")}
          ${feature("Honest diagnostics", "buddy doctor checks the embedded runtime, operating system, credential presence, and optional X11 desktop dependencies without printing secrets.")}
        </div>
      </section>

      <section id="compatibility">
        <div class="section-head">
          <h2>Compatibility</h2>
          <p class="section-copy">Only the platform and architecture actually built and tested are listed.</p>
        </div>
        <div class="panel">
          <p><strong>Package:</strong> buddy ${escapeHtml(version)} (<code>${escapeHtml(archList)}</code>)</p>
          <p><strong>Operating system:</strong> Linux. Only Debian 13 (trixie) amd64 has been built, smoke-tested, and inspected in this repository. The embedded Node 22 runtime requires glibc 2.28 or newer, but other distributions and versions have not been verified. Do not assume support without testing the package on your system.</p>
          <p><strong>Runtime dependencies:</strong> <code>libc6 (&gt;= 2.28)</code>, <code>libstdc++6</code>, <code>libgcc-s1</code>. Node.js is embedded; the package does not depend on a system Node.js.</p>
          <p><strong>Desktop control:</strong> not included in this CLI package. The X11 controller exists in the source tree but is not exposed by <code>buddy</code> yet.</p>
          <p><strong>Not included:</strong> the desktop application, persistent memory, secure credential storage, and vision transport.</p>
          <p><strong>Security policy:</strong> <a href="${escapeHtml(sourceUrl)}/blob/main/SECURITY.md">Report a vulnerability privately</a>.</p>
        </div>
      </section>

      <section id="troubleshooting">
        <div class="section-head">
          <h2>Troubleshooting</h2>
          <p class="section-copy">Diagnose the package and runtime before changing trust settings.</p>
        </div>
        <div class="grid">
          ${card("apt-cache policy shows no candidate", `<p class="muted">${aptEnabled ? "Run <code>sudo apt update</code> and confirm the source file and architecture. A missing candidate usually means the index was not fetched or the package does not support your architecture." : "Expected: no BUDDY APT repository is enabled for this build. Install the .deb directly or build from source. Do not add an unsigned repository."}</p>`)}
          ${card("Wrong architecture", `<p class="muted">Run <code>dpkg --print-architecture</code>. This release publishes <code>${escapeHtml(archList)}</code> only. Do not force-install a package built for another architecture.</p>`)}
          ${card("Signature or key error", `<p class="muted">Verify the repository URL and the full key fingerprint. Remove the stale keyring only after confirming the published fingerprint through a trusted channel. Never bypass verification with insecure APT options.</p>`)}
          ${card("Missing dependency", `<p class="muted">Run <code>sudo apt --fix-broken install</code> and check that <code>libc6</code>, <code>libstdc++6</code>, and <code>libgcc-s1</code> are available for your distribution. The package does not need system Node.js.</p>`)}
          ${card("Provider connection failure", `<p class="muted">Check <code>--base-url</code>, DNS, and the environment variable named by <code>--api-key-env</code>. Run <code>buddy doctor</code>; it reports presence, never the value.</p>`)}
          ${card("Logs and support", `<p class="muted">Inspect the exact APT error, then open an issue with the output of <code>buddy --version</code>, <code>buddy doctor</code>, and <code>dpkg -s buddy</code>. Remove secrets before posting.</p>`)}
        </div>
      </section>

      <section id="links">
        <div class="section-head">
          <h2>Source, releases, and support</h2>
          <p class="section-copy">BUDDY is MIT-licensed. The source repository is the authoritative support and release record.</p>
        </div>
        <div class="actions">
          <a href="${escapeHtml(sourceUrl)}">Source repository ↗</a>
          <a href="${escapeHtml(releasesUrl)}">Release history ↗</a>
          <a href="${escapeHtml(sourceUrl)}/issues">Support and issues ↗</a>
          <a href="${escapeHtml(sourceUrl)}/blob/main/LICENSE">MIT licence ↗</a>
          <a href="${escapeHtml(sourceUrl)}/blob/main/SECURITY.md">Security policy ↗</a>
        </div>
      </section>
    </main>

    <footer>
      <strong>BUDDY</strong> · maintained by marco_ · MIT licence
      <div class="footer-links">
        <a href="${escapeHtml(sourceUrl)}">Source</a>
        <a href="${escapeHtml(releasesUrl)}">Releases</a>
        <a href="${escapeHtml(sourceUrl)}/issues">Support</a>
        <a href="${escapeHtml(sourceUrl)}/blob/main/SECURITY.md">Security</a>
      </div>
      <p>Copyright © 2026 marco_. This page describes only the artifacts and checks produced by this repository. No legal entity, company registration, or hosted service is implied.</p>
    </footer>
  </div>
  <script>
    document.querySelectorAll("button[data-copy]").forEach((button) => {
      button.addEventListener("click", async () => {
        const original = button.textContent;
        try {
          await navigator.clipboard.writeText(button.dataset.copy);
          button.textContent = "Copied";
        } catch {
          button.textContent = "Copy unavailable";
        }
        window.setTimeout(() => { button.textContent = original; }, 1400);
      });
    });
  </script>
</body>
</html>
`;
}

