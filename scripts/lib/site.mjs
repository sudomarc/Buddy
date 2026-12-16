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
:root{color-scheme:light;--paper:#f5f2e9;--panel:#fffdf7;--panel-sunk:#e9e5d9;--ink:#171a16;--ink-soft:#384137;--muted:#596257;--forest:#315d43;--forest-line:#557d5d;--mineral:#a8c686;--accent:#b8df78;--accent-ink:#172117;--clay:#c36e4b;--warn:#87551d;--warn-bg:#fff3df;--warn-line:#d9a85f;--line:#252b24;--rule:#d1cbbb;--radius:2px;--shadow:7px 7px 0 rgba(23,26,22,.12);--shadow-hard:4px 4px 0 var(--line);--font-display:"Space Grotesk","Inter",ui-sans-serif,system-ui,sans-serif;--font-body:"Inter",ui-sans-serif,system-ui,sans-serif;--font-mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-family:var(--font-body);font-synthesis:none;text-rendering:optimizeLegibility}
:root[data-theme="dark"]{color-scheme:dark;--paper:#141a16;--panel:#202a22;--panel-sunk:#18221a;--ink:#f3f0e5;--ink-soft:#dce2d7;--muted:#b4c0b2;--forest:#a5cfae;--forest-line:#80a98a;--mineral:#a8c686;--accent:#c3e78c;--accent-ink:#172117;--clay:#e19a78;--warn:#f1cb8d;--warn-bg:#302819;--warn-line:#876333;--line:#080c09;--rule:#39463b;--shadow:7px 7px 0 rgba(0,0,0,.22);--shadow-hard:4px 4px 0 #050805}
@media(prefers-color-scheme:dark){:root{--paper:#141a16;--panel:#202a22;--panel-sunk:#18221a;--ink:#f3f0e5;--ink-soft:#dce2d7;--muted:#b4c0b2;--forest:#a5cfae;--forest-line:#80a98a;--mineral:#a8c686;--accent:#c3e78c;--accent-ink:#172117;--clay:#e19a78;--warn:#f1cb8d;--warn-bg:#302819;--warn-line:#876333;--line:#080c09;--rule:#39463b;--shadow:7px 7px 0 rgba(0,0,0,.22);--shadow-hard:4px 4px 0 #050805}
}
:root[data-theme="light"]{color-scheme:light;--paper:#f5f2e9;--panel:#fffdf7;--panel-sunk:#e9e5d9;--ink:#171a16;--ink-soft:#384137;--muted:#596257;--forest:#315d43;--forest-line:#557d5d;--mineral:#a8c686;--accent:#b8df78;--accent-ink:#172117;--clay:#c36e4b;--warn:#87551d;--warn-bg:#fff3df;--warn-line:#d9a85f;--line:#252b24;--rule:#d1cbbb;--shadow:7px 7px 0 rgba(23,26,22,.12);--shadow-hard:4px 4px 0 var(--line)}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:92px}body{margin:0;background:var(--paper);color:var(--ink);font:400 16px/1.65 var(--font-body);-webkit-font-smoothing:antialiased}
body::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background-image:linear-gradient(var(--rule) 1px,transparent 1px),linear-gradient(90deg,var(--rule) 1px,transparent 1px);background-size:64px 64px;opacity:.13;mask-image:linear-gradient(to bottom,black,transparent 78%)}
a{color:var(--forest);text-underline-offset:4px;text-decoration-thickness:1px}a:hover{color:var(--clay)}a:focus-visible,button:focus-visible{outline:3px solid var(--clay);outline-offset:4px}
.wrap{width:min(1180px,calc(100% - 48px));margin:0 auto;position:relative}
.topbar{position:sticky;top:0;z-index:10;display:flex;align-items:center;justify-content:space-between;gap:24px;padding:17px 0;background:color-mix(in srgb,var(--paper) 93%,transparent);backdrop-filter:blur(16px);border-bottom:1px solid var(--rule)}
.brand{display:inline-flex;align-items:center;gap:10px;font:700 1.15rem var(--font-display);letter-spacing:-.05em;color:var(--ink);text-decoration:none}.brand::before{content:"B";display:grid;place-items:center;width:34px;height:34px;background:var(--accent);border:1.5px solid var(--line);box-shadow:3px 3px 0 var(--line);font-size:1rem}.brand span{color:var(--forest-line)}
nav{display:flex;align-items:center;flex-wrap:wrap;gap:22px;font:600 .72rem var(--font-mono);letter-spacing:.08em;text-transform:uppercase}nav a{color:var(--ink-soft);text-decoration:none;padding:7px 0;border-bottom:1px solid transparent}nav a:hover{color:var(--forest);border-color:var(--forest)}
.theme-toggle{display:inline-grid;place-items:center;width:38px;height:38px;border:1px solid var(--rule);border-radius:50%;background:var(--panel);color:var(--ink);cursor:pointer}
.hero{display:grid;grid-template-columns:1.12fr .88fr;gap:60px;align-items:center;padding:86px 0 92px;border-top:0!important}.eyebrow,.kicker,.step-label,.field-row{font:600 .68rem/1.5 var(--font-mono);letter-spacing:.14em;text-transform:uppercase}.eyebrow{color:var(--forest);display:flex;align-items:center;gap:10px}.eyebrow::before{content:"";width:24px;height:2px;background:var(--clay)}
/* font-family: var(--font-display); font-family: var(--font-body); --radius: 2px; box-shadow: var(--shadow); */
h1,h2,h3{font-family:var(--font-display)}h1{max-width:760px;margin:18px 0 22px;font-size:clamp(3.3rem,7.2vw,6.2rem);line-height:.96;letter-spacing:-.075em;font-weight:700}h2{font-size:clamp(2rem,4vw,3.6rem);line-height:1.04;letter-spacing:-.065em;margin:0}h3{font-size:1.14rem;letter-spacing:-.025em;margin:0 0 9px}
.lead{max-width:60ch;color:var(--ink-soft);font-size:1.08rem}.actions{display:flex;flex-wrap:wrap;align-items:center;gap:14px;margin-top:28px}
.button{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:48px;padding:12px 18px;background:var(--accent);color:var(--accent-ink);font-weight:750;text-decoration:none;border:1.5px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow-hard);transition:transform .18s,box-shadow .18s,background .18s}.button:hover{background:var(--mineral);color:var(--accent-ink);transform:translate(-2px,-2px);box-shadow:7px 7px 0 var(--line)}.button--quiet{background:transparent;color:var(--ink);box-shadow:none}.button--quiet:hover{background:var(--panel);color:var(--ink);box-shadow:var(--shadow)}
.panel,.card{background:var(--panel);border:1px solid var(--rule);border-radius:var(--radius);box-shadow:var(--shadow)}.hero-panel{padding:26px;position:relative;overflow:hidden}.hero-panel::after{content:"B";position:absolute;right:-8px;top:-52px;font:700 15rem/.9 var(--font-display);letter-spacing:-.12em;color:var(--forest);opacity:.07;pointer-events:none}
.field-row{display:flex;flex-wrap:wrap;gap:8px 14px;color:var(--muted)}.field-row b{color:var(--forest);font-weight:700}.version{font:700 clamp(3rem,6vw,4.4rem)/1 var(--font-display);letter-spacing:-.08em;margin:16px 0 4px}
.terminal{position:relative;margin-top:18px;background:#17221a;color:#f2f1e8;border:1px solid #39463b;border-radius:5px;padding:18px;font:.76rem/1.8 var(--font-mono);overflow-wrap:anywhere;box-shadow:8px 8px 0 rgba(28,48,33,.13)}.terminal .prompt{color:#c8e89b;font-weight:700}.terminal .note{color:#aab8a9}
section{padding:82px 0;border-top:1px solid var(--rule)}.section-head{display:grid;grid-template-columns:1fr .65fr;gap:48px;align-items:end;margin-bottom:34px}.section-copy,.muted{color:var(--muted)}.section-copy{max-width:440px;margin:0 0 4px;font-size:.9rem}.kicker{color:var(--clay);margin:0 0 12px}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.stack{display:grid;gap:16px}.card{padding:23px;transition:transform .2s,border-color .2s,box-shadow .2s}.card:hover{transform:translateY(-3px);border-color:var(--forest);box-shadow:var(--shadow)}.card--step{padding-left:64px;position:relative}.card--step::before{content:attr(data-index);position:absolute;left:20px;top:22px;font:700 .72rem var(--font-mono);color:var(--accent-ink);background:var(--accent);border:1px solid var(--line);padding:4px 7px}.card--feature{border-left:4px solid var(--forest-line)}.card p{color:var(--muted);font-size:.87rem}.panel{padding:25px}.panel+.panel{margin-top:18px}
.step{margin-top:15px}.step-label{display:block;color:var(--muted);margin-bottom:7px}.command-row{display:flex;gap:8px;align-items:stretch}.command{flex:1;min-width:0;background:var(--panel-sunk);border:1px solid var(--rule);border-radius:var(--radius);padding:11px 13px;font:.75rem/1.65 var(--font-mono);overflow-wrap:anywhere;color:var(--ink)}
.copy{border:1px solid var(--rule);border-radius:var(--radius);padding:8px 13px;background:var(--panel);color:var(--ink);cursor:pointer;font:650 .68rem var(--font-mono);text-transform:uppercase;letter-spacing:.06em}.copy:hover{background:var(--accent);color:var(--accent-ink)}
.notice{border:1px solid var(--warn-line);border-left-width:4px;border-radius:var(--radius);background:var(--warn-bg);color:var(--warn);padding:14px 16px;margin-top:18px;font-size:.86rem}.notice strong{color:var(--ink)}
.defs{display:grid;gap:14px}.defs>div{border-top:1px solid var(--rule);padding-top:12px}.defs>div:first-child{border-top:0;padding-top:0}.defs dt{font:600 .68rem var(--font-mono);letter-spacing:.1em;text-transform:uppercase;color:var(--forest)}.defs dd{margin:5px 0 0;color:var(--ink-soft);font-size:.86rem}
.requirements{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:15px}.requirements .card{min-height:170px}.requirements .card h3{font-size:1.18rem}.requirements .card::before{content:"";display:block;width:28px;height:3px;background:var(--clay);margin-bottom:22px}
.checklist{list-style:none;margin:0;padding:0;display:grid;gap:12px}.checklist li{padding-left:27px;position:relative;color:var(--ink-soft)}.checklist li::before{content:"";position:absolute;left:0;top:.45em;width:12px;height:12px;background:var(--accent);border:1px solid var(--line)}
footer{border-top:1px solid var(--rule);padding:36px 0 50px}.footer-grid{display:grid;grid-template-columns:1.2fr .8fr;gap:38px;align-items:start}.footer-links{display:flex;flex-wrap:wrap;gap:16px 22px;font:600 .7rem var(--font-mono);text-transform:uppercase}.copyright{font:.68rem var(--font-mono);color:var(--muted);margin-top:22px}
@media(max-width:900px){.hero{grid-template-columns:1fr .9fr;gap:28px}.section-head{grid-template-columns:1fr;gap:15px}.requirements{grid-template-columns:1fr 1fr}
}
@media(max-width:700px){.wrap{width:calc(100% - 32px)}.topbar{align-items:flex-start;flex-direction:column;gap:12px}.topbar nav{gap:15px}.hero{grid-template-columns:1fr;padding:58px 0 66px}.hero-panel{max-width:520px}.footer-grid{grid-template-columns:1fr;gap:22px}.section-head{display:block}.section-copy{margin-top:12px}.grid,.requirements{grid-template-columns:1fr}section{padding:64px 0}
}
@media(max-width:460px){.wrap{width:calc(100% - 26px)}nav{gap:12px;font-size:.65rem}.command-row{display:block}.command-row .copy{margin-top:8px;width:100%}.card--step{padding-left:20px}.card--step::before{position:static;display:inline-block;margin-bottom:12px}h1{font-size:clamp(3rem,14vw,4.5rem)}
}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{scroll-behavior:auto!important;transition-duration:.01ms!important;animation-duration:.01ms!important}.button:hover{transform:none}
}
@media print{body::before{display:none}.copy,.theme-toggle{display:none}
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
          <p class="muted">Running <code>buddy</code> opens the interactive interface. Choose a provider with <code>/connect</code>, enter the API key through hidden input, then pick a model with <code>/models</code>. On Linux, the credential is stored through the desktop Secret Service. Outside a terminal, use <code>buddy auth login</code> and <code>buddy models</code>.</p>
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
            <p class="muted">Provider credentials are stored in the operating system Secret Service on Linux. Removing the package does not remove credentials from your keyring.</p>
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
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#f5f2e9" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#141a16" media="(prefers-color-scheme: dark)">
  <meta name="description" content="BUDDY is a local-first personal AI agent with guarded Linux X11 computer control, explicit permission modes and a verified Debian package.">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <link rel="icon" href="favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="assets/fonts.css">
  <meta property="og:type" content="website">
  <meta property="og:title" content="BUDDY — Your AI. Your Models. Your Rules.">
  <meta property="og:description" content="A personal AI agent built around your models, your keys and explicit permissions.">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <title>BUDDY — Your AI. Your Models. Your Rules.</title>
  <script>try{const t=localStorage.getItem("buddy-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t;}catch{}</script>
  <style>${STYLES}</style>
</head>
<body>
  <div class="wrap">
    <header class="topbar">
      <a class="brand" href="#top">BUDDY<span>/</span>PERSONAL AI</a>
      <button class="theme-toggle" type="button" id="theme-toggle" aria-label="Switch color theme" title="Switch color theme">◐</button>
      <nav aria-label="Main navigation">
        <a href="#install">Install</a>
        <a href="#updates">Updates</a>
        <a href="#features">Features</a>
        <a href="#computer-control">Computer control</a>
        <a href="${escapeHtml(sourceUrl)}">Source</a>
        <a href="${escapeHtml(releasesUrl)}">Releases</a>
      </nav>
    </header>

    <main id="top">
      <section class="hero" style="border-top:0">
        <div>
          <p class="eyebrow">CLI release · Linux · ${escapeHtml(archList)}</p>
          <h1>Your AI. Your models. Your rules.</h1>
          <p class="lead">BUDDY is a local-first personal AI agent built around ownership and explicit boundaries. Bring your own provider, keep your credentials protected, and decide which tools the agent may use. This release adds guarded computer control to the interactive CLI on configured Linux X11 desktops.</p>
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
          ${feature("Provider independence", "Talk to any OpenAI-compatible chat-completions endpoint. Store a key with buddy auth login; on Linux it is held by the desktop Secret Service, never printed, and shown only as a short fingerprint.")}
          ${feature("Bounded, permissioned loop", "The agent stops after a configurable number of steps. Tool arguments are checked against a strict JSON Schema before execution, and the policy denies ungranted tools.")}
          ${feature("Honest diagnostics", "buddy doctor checks the embedded runtime, operating system, the configured provider and its credential, the credential file permissions, and optional X11 desktop dependencies without printing secrets.")}
          ${feature("Guarded computer control", "The interactive Linux X11 path exposes validated screenshots, window and pointer controls, text entry and key chords only when the selected model is explicitly configured for vision and tool calling.")}
        </div>
      </section>

      <section id="computer-control">
        <div class="section-head">
          <div>
            <p class="kicker">Computer control</p>
            <h2>Give BUDDY access within clear boundaries.</h2>
          </div>
          <p class="section-copy">The interactive CLI can inspect and operate a Linux X11 desktop when its model is explicitly configured for vision and tool calling. Screen captures are sent to the provider selected by the user.</p>
        </div>
        <div class="grid">
          <article class="card">
            <p class="kicker">MODE 01</p>
            <h3>Libre</h3>
            <p>Routine actions and sensitive actions can run without a prompt. Destructive text entry and key presses still require explicit confirmation.</p>
          </article>
          <article class="card">
            <p class="kicker">MODE 02 · DEFAULT</p>
            <h3>Demande</h3>
            <p>Routine window inspection is allowed. Each sensitive or destructive action asks for a separate, one-time approval.</p>
          </article>
          <article class="card">
            <p class="kicker">MODE 03</p>
            <h3>Observation</h3>
            <p>Window enumeration only. Screenshot capture, pointer operations and keyboard input are denied.</p>
          </article>
          <article class="card">
            <p class="kicker">FRESH CONTEXT</p>
            <h3>One screenshot, one action</h3>
            <p>Every computer action needs a screenshot from a previous model step. It must be less than 30 seconds old at execution and cannot authorize a second action.</p>
          </article>
          <article class="card">
            <p class="kicker">EMERGENCY CONTROL</p>
            <h3>Stop means stop</h3>
            <p><code>/stop</code> halts the active computer controller and aborts the current turn, including while an approval is pending. <code>/resume</code> explicitly re-enables computer control.</p>
          </article>
          <article class="card">
            <p class="kicker">LOCAL AUDIT</p>
            <h3>Actions leave a trace</h3>
            <p>The JSONL log at <code>~/.config/buddy/computer-actions.log</code> records targets, decisions and outcomes. Typed text is reduced to a length and short hash; key names and raw text are not stored.</p>
          </article>
        </div>
        <div class="notice"><strong>Platform boundary:</strong> this integration is Linux X11 only and requires <code>xdotool</code>, <code>wmctrl</code>, <code>scrot</code> and a visible <code>yad</code> stop indicator. Wayland and native Windows/macOS control are not supported by this interactive CLI integration. Model capability declarations are explicit operator assertions, not automatic provider detection.</div>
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
            <div><dt>Desktop control</dt><dd>available only through the guarded interactive Linux X11 path when the selected model explicitly supports vision and tool calling. Other native desktop hosts are not integrated.</dd></div>
            <div><dt>Not included</dt><dd>the desktop application and durable memory. Linux provider keys are stored through Secret Service using <code>secret-tool</code>; native Windows and macOS vault integrations are not enabled in this release.</dd></div>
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
    document.getElementById("theme-toggle")?.addEventListener("click", () => {
      const current = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
      const next = current === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem("buddy-theme", next); } catch {}
      document.getElementById("theme-toggle").setAttribute("aria-label", next === "dark" ? "Switch to light theme" : "Switch to dark theme");
    });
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