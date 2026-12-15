/**
 * Renders the BUDDY product page using the CARBONE design language:
 * warm paper, near-black ink, forest green as a structural accent and the bright
 * mineral green as punctuation, square geometry with frank borders and offset
 * hard shadows, Space Grotesk for display, Inter for reading, monospace for
 * technical labels. Both themes are designed separately, not inverted.
 */

const QUOT = String.fromCharCode(34);
const APOS = String.fromCharCode(39);
const escapeHtml = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll(QUOT, "&quot;")
    .replaceAll(APOS, "&#39;");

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
  <article class="card card--feature">
    <h3>${escapeHtml(title)}</h3>
    <p class="muted">${escapeHtml(body)}</p>
  </article>`;

const STYLES = `
  :root {
    color-scheme: light;
    /* CARBONE: warm paper, ink, forest, mineral, bright punctuation accent. */
    --paper: #f7f3e8;
    --panel: #ffffff;
    --panel-sunk: #efe9da;
    --ink: #111111;
    --ink-soft: #3f4238;
    --muted: #55584c;
    --forest: #2f5d40;
    --forest-line: #4a7c59;
    --mineral: #a8c686;
    --accent: #b8e56a;
    --accent-ink: #111111;
    --warn: #8a5a12;
    --warn-bg: #fdf3dd;
    --warn-line: #d9a13b;
    --line: #16170f;
    --rule: #cfc7b2;
    --radius: 2px;
    --shadow: 5px 5px 0 var(--line);
    --shadow-sm: 3px 3px 0 var(--line);
    --font-display: "Space Grotesk", "Inter", ui-sans-serif, system-ui, sans-serif;
    --font-body: "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    --font-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
    font-family: var(--font-body);
  }

  @media (prefers-color-scheme: dark) {
    :root {
      color-scheme: dark;
      --paper: #171c18;
      --panel: #202720;
      --panel-sunk: #12161300;
      --panel-sunk: #121613;
      --ink: #f4f1e6;
      --ink-soft: #e3e0d3;
      --muted: #c3c7ba;
      --forest: #9fd0a8;
      --forest-line: #6f9d7c;
      --mineral: #a8c686;
      --accent: #b8e56a;
      --accent-ink: #111111;
      --warn: #f2cf8d;
      --warn-bg: #2a2517;
      --warn-line: #8a5a12;
      --line: #0b0e0a;
      --rule: #3a4238;
      --shadow: 5px 5px 0 #05070400;
      --shadow: 5px 5px 0 #050704;
      --shadow-sm: 3px 3px 0 #050704;
    }
  }

  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--paper);
    color: var(--ink);
    line-height: 1.6;
    -webkit-font-smoothing: antialiased;
  }
  /* Geometric hairline motif, on-brand and non-decorative. */
  body::before {
    content: "";
    position: fixed;
    inset: 0;
    pointer-events: none;
    background-image: repeating-linear-gradient(to right, var(--rule) 0 1px, transparent 1px 96px);
    opacity: .35;
  }
  a { color: var(--forest); text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 3px; }
  a:hover { color: var(--ink); }
  a:focus-visible, button:focus-visible {
    outline: 3px solid var(--forest-line);
    outline-offset: 2px;
    border-radius: var(--radius);
  }
  .wrap { width: min(1120px, calc(100% - 40px)); margin: 0 auto; position: relative; }
  .topbar {
    display: flex; align-items: baseline; justify-content: space-between; gap: 24px;
    padding: 22px 0 18px; border-bottom: 2px solid var(--ink);
  }
  .brand { font-family: var(--font-display); font-weight: 700; color: var(--ink); text-decoration: none; letter-spacing: -.02em; font-size: 1.1rem; }
  .brand span { color: var(--forest-line); }
  nav { display: flex; flex-wrap: wrap; gap: 20px; font-size: .88rem; font-family: var(--font-mono); text-transform: uppercase; letter-spacing: .08em; }
  nav a { color: var(--ink-soft); text-decoration: none; padding-bottom: 2px; border-bottom: 2px solid transparent; }
  nav a:hover { border-bottom-color: var(--forest-line); color: var(--ink); }

  .hero { display: grid; grid-template-columns: 1.2fr .8fr; gap: 48px; align-items: start; padding: 64px 0 52px; }
  .eyebrow { font-family: var(--font-mono); font-size: .76rem; letter-spacing: .14em; text-transform: uppercase; color: var(--muted); margin: 0; }
  h1 {
    font-family: var(--font-display); font-weight: 700; letter-spacing: -.035em;
    margin: 18px 0 14px; font-size: clamp(2.4rem, 5.4vw, 4.2rem); line-height: 1.02;
  }
  h2 { font-family: var(--font-display); font-weight: 700; letter-spacing: -.03em; margin: 0; font-size: clamp(1.5rem, 2.6vw, 2rem); }
  h3 { font-family: var(--font-display); font-weight: 700; margin: 0 0 10px; font-size: 1.06rem; letter-spacing: -.01em; }
  .lead { max-width: 60ch; color: var(--ink-soft); font-size: 1.08rem; }
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 18px; margin-top: 28px; }
  .button {
    display: inline-flex; align-items: center; gap: 10px; padding: 12px 18px;
    background: var(--accent); color: var(--accent-ink); font-weight: 600; text-decoration: none;
    border: 2px solid var(--ink); border-radius: var(--radius); box-shadow: var(--shadow-sm);
  }
  .button:hover { background: var(--mineral); color: var(--accent-ink); transform: translate(-1px,-1px); box-shadow: var(--shadow); }
  .button--quiet { background: transparent; color: var(--ink); box-shadow: none; }
  .button--quiet:hover { background: var(--panel-sunk); box-shadow: var(--shadow-sm); }

  .panel, .card { background: var(--panel); border: 2px solid var(--ink); border-radius: var(--radius); box-shadow: var(--shadow); }
  .hero-panel { padding: 22px; }
  .field-row { display: flex; flex-wrap: wrap; gap: 8px 14px; font-family: var(--font-mono); font-size: .74rem; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
  .field-row b { color: var(--ink); font-weight: 600; }
  .version { font-family: var(--font-display); font-weight: 700; font-size: 2.6rem; letter-spacing: -.04em; margin: 6px 0 2px; }
  .terminal {
    margin-top: 14px; background: var(--panel-sunk); border: 2px solid var(--ink); border-radius: var(--radius);
    padding: 14px; font-family: var(--font-mono); font-size: .84rem; line-height: 1.7; overflow-wrap: anywhere;
  }
  .terminal .prompt { color: var(--forest-line); font-weight: 600; }
  .terminal .note { color: var(--muted); }
  .rule { border: 0; border-top: 2px solid var(--ink); margin: 0; }

  section { padding: 52px 0; border-top: 2px solid var(--ink); }
  .section-head { display: flex; justify-content: space-between; align-items: end; gap: 28px; margin-bottom: 26px; }
  .section-copy, .muted { color: var(--muted); }
  .kicker { font-family: var(--font-mono); font-size: .74rem; letter-spacing: .12em; text-transform: uppercase; color: var(--forest-line); margin: 0 0 6px; }
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 22px; }
  .stack { display: grid; gap: 22px; }
  .card { padding: 20px; }
  .card--step { padding-left: 58px; position: relative; }
  .card--step::before {
    content: attr(data-index); position: absolute; left: 18px; top: 18px;
    font-family: var(--font-mono); font-size: .8rem; font-weight: 600;
    color: var(--accent-ink); background: var(--accent); border: 2px solid var(--ink);
    border-radius: var(--radius); padding: 2px 7px;
  }
  .card--feature { border-left: 6px solid var(--forest-line); }
  .panel { padding: 24px; }
  .panel + .panel { margin-top: 22px; }

  .step { margin-top: 16px; }
  .step-label { display: block; font-family: var(--font-mono); font-size: .74rem; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); margin-bottom: 7px; }
  .command-row { display: flex; gap: 10px; align-items: stretch; }
  .command {
    flex: 1; min-width: 0; background: var(--panel-sunk); border: 2px solid var(--ink); border-radius: var(--radius);
    padding: 12px 14px; font-family: var(--font-mono); font-size: .84rem; line-height: 1.6;
    overflow-wrap: anywhere; color: var(--ink);
  }
  .copy {
    border: 2px solid var(--ink); border-radius: var(--radius); padding: 8px 14px; background: var(--panel);
    color: var(--ink); cursor: pointer; font: 600 .78rem/1.4 var(--font-mono); text-transform: uppercase; letter-spacing: .06em;
  }
  .copy:hover { background: var(--accent); }
  .notice {
    border: 2px solid var(--warn-line); border-left-width: 8px; border-radius: var(--radius);
    background: var(--warn-bg); color: var(--warn); padding: 14px 16px; margin-top: 18px; font-size: .95rem;
  }
  .notice strong { color: var(--ink); }
  .defs { display: grid; gap: 14px; }
  .defs > div { border-top: 2px solid var(--rule); padding-top: 12px; }
  .defs > div:first-child { border-top: 0; padding-top: 0; }
  .defs dt { font-family: var(--font-mono); font-size: .74rem; letter-spacing: .1em; text-transform: uppercase; color: var(--muted); }
  .defs dd { margin: 4px 0 0; color: var(--ink-soft); }
  .requirements { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px; }
  .checklist { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
  .checklist li { padding-left: 26px; position: relative; color: var(--ink-soft); }
  .checklist li::before {
    content: ""; position: absolute; left: 0; top: .45em; width: 12px; height: 12px;
    background: var(--accent); border: 2px solid var(--ink); border-radius: var(--radius);
  }

  footer { border-top: 2px solid var(--ink); padding: 30px 0 56px; }
  .footer-grid { display: grid; grid-template-columns: 1.2fr .8fr; gap: 32px; align-items: start; }
  .footer-links { display: flex; flex-wrap: wrap; gap: 18px; font-family: var(--font-mono); font-size: .8rem; }
  .copyright { font-family: var(--font-mono); font-size: .78rem; color: var(--muted); margin-top: 18px; }

  @media (max-width: 860px) {
    .hero { grid-template-columns: 1fr; gap: 28px; padding-top: 44px; }
    .footer-grid { grid-template-columns: 1fr; gap: 20px; }
    .section-head { display: block; }
    .section-copy { margin-top: 10px; }
    .grid, .requirements { grid-template-columns: 1fr; }
  }
  @media (max-width: 460px) {
    .wrap { width: calc(100% - 26px); }
    nav { gap: 12px; font-size: .74rem; }
    .command-row { display: block; }
    .command-row .copy { margin-top: 8px; }
    .card--step { padding-left: 20px; }
    .card--step::before { position: static; display: inline-block; margin-bottom: 10px; }
  }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { transition-duration: .01ms !important; animation-duration: .01ms !important; }
    .button:hover { transform: none; }
  }
  @media print {
    body::before { display: none; }
    .copy { display: none; }
  }
`;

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

  const stepCard = (index, title, body) => `
  <article class="card card--step" data-index="${escapeHtml(index)}">
    <h3>${escapeHtml(title)}</h3>
    ${body}
  </article>`;

  const installSection = aptEnabled
    ? `
      <section id="install">
        <div class="section-head">
          <div>
            <p class="kicker">Installation</p>
            <h2>Install with APT</h2>
          </div>
          <p class="section-copy">Add the signed repository once. APT then installs and upgrades BUDDY like any other system package.</p>
        </div>
        <div class="grid">
          ${stepCard("01", "Check your architecture", `
            <p class="muted">This repository publishes <strong>${escapeHtml(archList)}</strong> packages.</p>
            ${commandRow("dpkg --print-architecture")}
          `)}
          ${stepCard("02", "Install the repository key", `
            <p class="muted">The key is scoped to this repository with <code>signed-by=</code>; it is not added as a global trust anchor.</p>
            ${step("Create the keyring directory", "sudo install -d -m 0755 /etc/apt/keyrings")}
            ${step("Download and dearmor the public key", `curl -fsSL ${aptBaseUrl}/KEY.asc | sudo gpg --dearmor --yes -o /etc/apt/keyrings/buddy.gpg`)}
            <p class="muted">Published fingerprint: <code>${escapeHtml(keyFingerprint)}</code>. Verify it through a trusted channel before first use.</p>
          `)}
          ${stepCard("03", "Add the signed source", `
            ${commandRow(`echo "deb [arch=${archList} signed-by=/etc/apt/keyrings/buddy.gpg] ${aptBaseUrl} stable main" | sudo tee /etc/apt/sources.list.d/buddy.list`)}
            <div class="notice">Never use <code>trusted=yes</code>, <code>allow-insecure=yes</code>, or <code>apt-key</code>. If APT reports a signature error, stop and verify the key and repository URL.</div>
          `)}
          ${stepCard("04", "Refresh and verify", `
            ${step("Refresh indexes", "sudo apt update")}
            ${step("The Candidate field must show a version", "apt-cache policy buddy")}
          `)}
        </div>
        <div class="panel">
          <p class="kicker">05 — Install</p>
          <h3>Install BUDDY</h3>
          ${commandRow("sudo apt install buddy")}
          ${step("Verify the installed program", "buddy --version")}
        </div>
        <div class="panel">
          <h3>First run</h3>
          <p class="muted">Running <code>buddy</code> opens the interactive interface. Choose a provider with <code>/connect</code>, paste its API key when prompted (the input is hidden and stored in an owner-only file), then pick a model with <code>/models</code>. Outside a terminal, use <code>buddy auth login</code> and <code>buddy models</code>.</p>
          ${commandRow("buddy")}
          ${step("Store a key without the interface", "buddy auth login openai")}
          ${step("See what is stored", "buddy auth list")}
        </div>
        <div class="panel">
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
          <div>
            <p class="kicker">Installation</p>
            <h2>Install from a verified package</h2>
          </div>
          <p class="section-copy">This build has no signed APT repository yet. Install the package file directly, or build from source.</p>
        </div>
        <div class="panel">
          <div class="notice"><strong>APT repository not enabled.</strong> This site was generated without a production signing key. Do not add an unsigned BUDDY repository, and do not expect <code>apt-cache policy buddy</code> to show a candidate from this project.</div>
          <h3 style="margin-top:20px">1. Check your architecture</h3>
          ${commandRow("dpkg --print-architecture")}
          <p class="muted">This package supports <strong>${escapeHtml(archList)}</strong> only.</p>
          <h3 style="margin-top:20px">2. Download and verify</h3>
          ${
            debFile
              ? `<p><a class="button" href="${escapeHtml(debHref)}">Download ${escapeHtml(debFile)}</a> <span class="muted">${escapeHtml(debSizeLabel)}</span></p>
          <p class="muted">SHA-256: <code>${escapeHtml(debChecksum)}</code></p>
          ${step("Verify the downloaded file", `sha256sum ${debFile}`)}`
              : `<p class="muted">No package artifact was available when this page was generated. Build it with <code>npm run package:deb</code>.</p>`
          }
          <h3 style="margin-top:20px">3. Install</h3>
          ${debFile ? commandRow(`sudo apt install ./${debFile}`) : ""}
          ${step("Verify the installed program", "buddy --version")}
        </div>
      </section>`;

  const updatesSection = aptEnabled
    ? `
      <section id="updates">
        <div class="section-head">
          <div>
            <p class="kicker">Maintenance</p>
            <h2>Updates and removal</h2>
          </div>
          <p class="section-copy">APT upgrades BUDDY through the same signed source.</p>
        </div>
        <div class="grid">
          <article class="card">
            <h3>Update BUDDY</h3>
            ${commandRow("sudo apt update && sudo apt upgrade buddy")}
            <p class="muted">A newer upstream version appears only after a release is published and the indexes are refreshed.</p>
          </article>
          <article class="card">
            <h3>Remove BUDDY</h3>
            ${commandRow("sudo apt remove buddy")}
            <p class="muted">The CLI stores provider keys in <code>~/.config/buddy/auth.json</code> and settings in <code>~/.config/buddy/config.json</code>. Removing the package leaves that directory behind; delete it by hand if you want no trace.</p>
          </article>
        </div>
      </section>`
    : `
      <section id="updates">
        <div class="section-head">
          <div>
            <p class="kicker">Maintenance</p>
            <h2>Updates and removal</h2>
          </div>
          <p class="section-copy">A directly installed .deb does not receive automatic updates.</p>
        </div>
        <div class="grid">
          <article class="card">
            <h3>Update BUDDY</h3>
            <p class="muted">Download the newer .deb from the release page, verify its SHA-256, then install it with <code>sudo apt install ./<new-file>.deb</code>. APT replaces the older package.</p>
          </article>
          <article class="card">
            <h3>Remove BUDDY</h3>
            ${commandRow("sudo apt remove buddy")}
            <p class="muted">The CLI stores provider keys in <code>~/.config/buddy/auth.json</code> and settings in <code>~/.config/buddy/config.json</code>. Removing the package leaves that directory behind; delete it by hand if you want no trace.</p>
          </article>
        </div>
      </section>`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#f7f3e8" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#171c18" media="(prefers-color-scheme: dark)">
  <meta name="description" content="BUDDY is a local-first personal AI agent. Install the command-line interface from a verified Debian package.">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <link rel="icon" href="favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="assets/fonts.css">
  <meta property="og:type" content="website">
  <meta property="og:title" content="BUDDY — a personal AI agent that runs on your machine">
  <meta property="og:description" content="A bounded, permissioned agent loop over any OpenAI-compatible provider. Debian package for ${escapeHtml(archList)}.">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <title>BUDDY — a personal AI agent that runs on your machine</title>
  <style>${STYLES}</style>
</head>
<body>
  <div class="wrap">
    <header class="topbar">
      <a class="brand" href="#top">BUDDY<span>/</span>CLI</a>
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
          <p class="eyebrow">CLI release · Linux · ${escapeHtml(archList)}</p>
          <h1>A personal AI agent that runs on your machine.</h1>
          <p class="lead">BUDDY connects to any OpenAI-compatible provider, runs a bounded agent loop, validates every tool argument, and denies tools unless you grant permission. This release ships an interactive terminal interface plus the command-line surface around it.</p>
          <div class="actions">
            <a class="button" href="#install">Install BUDDY</a>
            <a class="button button--quiet" href="${escapeHtml(sourceUrl)}">Inspect the source ↗</a>
          </div>
        </div>
        <aside class="panel hero-panel">
          <div class="field-row"><span>Release</span><b>${escapeHtml(version)}</b><span>·</span><span>${escapeHtml(archList)}</span></div>
          <div class="version">${escapeHtml(version)}</div>
          <p class="muted">Self-contained Debian package · Node.js embedded</p>
          <div class="terminal">
            <div><span class="prompt">$</span> buddy</div>
            <div class="note">interactive interface: pick a provider, store a key, choose a model</div>
            <div><span class="prompt">$</span> buddy --version</div>
            <div>buddy ${escapeHtml(version)}</div>
          </div>
          <p class="muted">${aptEnabled ? "Signed APT repository available." : "Direct .deb installation. APT repository not enabled."}</p>
        </aside>
      </section>

      ${installSection}
      ${updatesSection}

      <section id="features">
        <div class="section-head">
          <div>
            <p class="kicker">Capabilities</p>
            <h2>What this release does</h2>
          </div>
          <p class="section-copy">Real capabilities in the packaged CLI, not planned features.</p>
        </div>
        <div class="requirements">
          ${feature("Interactive terminal interface", "Running buddy opens a conversational interface with a line editor, streamed replies, arrow-key provider and model pickers, and hidden API-key entry.")}
          ${feature("Provider independence", "Talk to any OpenAI-compatible chat-completions endpoint. Store a key once with buddy auth login; it is kept in an owner-only file, never printed, and shown only as a fingerprint.")}
          ${feature("Bounded, permissioned loop", "The agent stops after a configurable number of steps. Tool arguments are checked against a strict JSON Schema before execution, and the policy denies ungranted tools.")}
          ${feature("Honest diagnostics", "buddy doctor checks the embedded runtime, operating system, the configured provider and its credential, the credential file permissions, and optional X11 desktop dependencies without printing secrets.")}
        </div>
      </section>

      <section id="compatibility">
        <div class="section-head">
          <div>
            <p class="kicker">Compatibility</p>
            <h2>What runs where</h2>
          </div>
          <p class="section-copy">Only the platform and architecture actually built and tested are listed.</p>
        </div>
        <div class="panel">
          <dl class="defs">
            <div><dt>Package</dt><dd>buddy ${escapeHtml(version)} (<code>${escapeHtml(archList)}</code>)</dd></div>
            <div><dt>Operating system</dt><dd>Linux. Only Debian 13 (trixie) amd64 has been built, smoke-tested, and inspected in this repository. The embedded Node 22 runtime requires glibc 2.28 or newer, but other distributions and versions have not been verified. Do not assume support without testing the package on your system.</dd></div>
            <div><dt>Runtime dependencies</dt><dd><code>libc6 (>= 2.28)</code>, <code>libstdc++6</code>, <code>libgcc-s1</code>. Node.js is embedded; the package does not depend on a system Node.js.</dd></div>
            <div><dt>Desktop control</dt><dd>not included in this CLI package. The X11 controller exists in the source tree but is not exposed by <code>buddy</code> yet.</dd></div>
            <div><dt>Not included</dt><dd>the desktop application, persistent memory, OS keychain credential storage, and vision transport. Provider keys are kept in an owner-only file under <code>~/.config/buddy</code>, not in a system keychain.</dd></div>
            <div><dt>Security policy</dt><dd><a href="${escapeHtml(sourceUrl)}/blob/main/SECURITY.md">Report a vulnerability privately</a>.</dd></div>
          </dl>
        </div>
      </section>

      <section id="troubleshooting">
        <div class="section-head">
          <div>
            <p class="kicker">Troubleshooting</p>
            <h2>Diagnose before changing trust settings</h2>
          </div>
          <p class="section-copy">Work through the failure mode before relaxing any APT security option.</p>
        </div>
        <div class="grid">
          <article class="card">
            <h3>No candidate package</h3>
            <p class="muted">${aptEnabled ? "Run <code>sudo apt update</code> and confirm the source file and architecture. A missing candidate usually means the index was not fetched or the package does not support your architecture." : "Expected: no BUDDY APT repository is enabled for this build. Install the .deb directly or build from source. Do not add an unsigned repository."}</p>
          </article>
          <article class="card">
            <h3>Wrong architecture</h3>
            <p class="muted">Run <code>dpkg --print-architecture</code>. This release publishes <code>${escapeHtml(archList)}</code> only. Do not force-install a package built for another architecture.</p>
          </article>
          <article class="card">
            <h3>Signature or key error</h3>
            <p class="muted">Verify the repository URL and the full key fingerprint. Remove the stale keyring only after confirming the published fingerprint through a trusted channel. Never bypass verification with insecure APT options.</p>
          </article>
          <article class="card">
            <h3>Missing dependency</h3>
            <p class="muted">Run <code>sudo apt --fix-broken install</code> and check that <code>libc6</code>, <code>libstdc++6</code>, and <code>libgcc-s1</code> are available for your distribution. The package does not need system Node.js.</p>
          </article>
          <article class="card">
            <h3>Provider connection failure</h3>
            <p class="muted">Check the endpoint with <code>buddy providers</code>, confirm the stored credential with <code>buddy auth list</code>, and list the models with <code>buddy models</code>. Inside the interface, <code>/key</code> shows which credential is active and <code>/models</code> reloads the catalogue. Run <code>buddy doctor</code>; it reports presence, never the value.</p>
          </article>
          <article class="card">
            <h3>Logs and support</h3>
            <p class="muted">Inspect the exact APT error, then open an issue with the output of <code>buddy --version</code>, <code>buddy doctor</code>, and <code>dpkg -s buddy</code>. Remove secrets before posting.</p>
          </article>
        </div>
      </section>

      <section id="trust">
        <div class="section-head">
          <div>
            <p class="kicker">Trust</p>
            <h2>Source, releases, and support</h2>
          </div>
          <p class="section-copy">BUDDY is MIT-licensed. The source repository is the authoritative support and release record.</p>
        </div>
        <div class="panel">
          <ul class="checklist">
            <li>Install packages only from the signed repository above, or from the exact <code>.deb</code> whose SHA-256 is published on this page and on the release.</li>
            <li>The APT metadata is signed by <code>BUDDY Archive</code>, fingerprint <code>${escapeHtml(keyFingerprint ?? "not published in this build")}</code>. Do not accept an unsigned repository.</li>
            <li>Report vulnerabilities privately through the security advisory flow rather than a public issue.</li>
          </ul>
          <div class="actions">
            <a href="${escapeHtml(sourceUrl)}">Source repository ↗</a>
            <a href="${escapeHtml(releasesUrl)}">Release history ↗</a>
            <a href="${escapeHtml(sourceUrl)}/issues">Support and issues ↗</a>
            <a href="${escapeHtml(sourceUrl)}/blob/main/LICENSE">MIT licence ↗</a>
            <a href="${escapeHtml(sourceUrl)}/blob/main/SECURITY.md">Security policy ↗</a>
          </div>
        </div>
      </section>
    </main>

    <footer>
      <div class="footer-grid">
        <div>
          <strong>BUDDY</strong> · the command-line surface of a local-first personal AI agent
          <div class="footer-links">
            <a href="${escapeHtml(sourceUrl)}">Source</a>
            <a href="${escapeHtml(releasesUrl)}">Releases</a>
            <a href="${escapeHtml(sourceUrl)}/issues">Support</a>
            <a href="${escapeHtml(sourceUrl)}/blob/main/SECURITY.md">Security</a>
            <a href="${escapeHtml(sourceUrl)}/blob/main/LICENSE">MIT licence</a>
          </div>
        </div>
        <p class="muted">This page describes only the artifacts and checks produced by this repository. No legal entity, company registration, or hosted service is implied.</p>
      </div>
      <p class="copyright">Copyright © 2026 marco_ · MIT licence · Built from release metadata, not hand-edited.</p>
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