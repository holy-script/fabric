/**
 * Fabric HQ — Imperial Jade, Kintsugi Gold & Dehua White Porcelain HTML Renderer
 *
 * Exports:
 * - renderSignInHtml(): Framed porcelain-jade-gold sanctuary Sign-In Lounge
 * - renderMissionControlHtml(): Full 6-workspace living Command Console
 */

import { SUNDAY_STUDIO_CSS } from "./ui-styles.js";
import { CONSOLE_CLIENT_JS, SIGNIN_CLIENT_JS } from "./ui-script.js";

const ASSET_VER = "jade4";

function getPostHogAppUrl(): string {
  const raw = (process.env.POSTHOG_APP_URL || "").trim();
  if (raw.startsWith("https://")) {
    return raw.replace(/"/g, "&quot;");
  }
  return "https://eu.posthog.com";
}

function getClarityAppUrl(): string {
  const raw = (process.env.CLARITY_APP_URL || "").trim();
  if (raw.startsWith("https://")) {
    return raw.replace(/"/g, "&quot;");
  }
  return "https://clarity.microsoft.com/projects/view/100axk58wym/dashboard";
}

const FAVICON_SVG = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' rx='10' fill='%230B1210'/><rect x='5' y='5' width='54' height='54' rx='6' fill='none' stroke='%23EBC86E' stroke-width='2.2'/><path d='M20 18h24v7H28v6h13v7H28v10h-8V18z' fill='%23F4F1E8'/><rect x='40' y='40' width='12' height='12' rx='2' fill='%235CE0B2'/></svg>`;

const CORNER_SVG = (cls: string) =>
  `<svg class="corner-ornament ${cls}" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M1 19V5a4 4 0 0 1 4-4h14"/><path d="M5 14V7a2 2 0 0 1 2-2h7" opacity="0.72"/><path d="M1 10l4 2 2 4" opacity="0.55"/></svg>`;

const DIVIDER_HTML = `<div class="porcelain-divider" aria-hidden="true"><svg viewBox="0 0 56 16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M2 8h13c3 0 5-5 13-5s10 5 13 5h13"/><circle cx="28" cy="8" r="2.2" fill="currentColor" opacity="0.85"/><path d="M20 8c2.5 2.8 5 4 8 4s5.5-1.2 8-4" opacity="0.7"/></svg></div>`;

const MEDALLION = (slug: string, alt: string, size: "sm" | "" | "lg" = "") =>
  `<div class="motif-medallion${size ? " " + size : ""}"><img src="/api/dashboard?asset=${slug}&v=${ASSET_VER}" alt="${alt}" onerror="this.parentElement.style.display='none'" /></div>`;

const ATMOSPHERE_HTML = `<div id="porcelainAtmosphere" aria-hidden="true">
  <svg class="mist-wisp w1" viewBox="0 0 520 140" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M10 90c60-30 110 20 180-10s120-50 200-15 90 10 120-5"/><path d="M40 115c80-20 140 15 220-12s130-25 220-8" opacity="0.6"/></svg>
  <svg class="mist-wisp w2" viewBox="0 0 520 140" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M15 70c70-25 130 22 210-12s110-38 210-10 70 12 80 4"/></svg>
  <svg class="scroll-foliage sf-left" data-sf-speed="-95" data-sf-rot="10" data-sf-scale="1.18" viewBox="0 0 120 220" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 214C28 158 34 94 26 10" opacity="0.65"/><path d="M24 148c28-14 54-10 76-28-24 22-46 32-76 28Z" fill="currentColor" opacity="0.28"/><path d="M28 104c24-22 50-24 72-46-18 28-40 44-72 46Z" fill="currentColor" opacity="0.24"/><path d="M26 62c18-24 38-34 56-52-12 26-30 44-56 52Z" fill="currentColor" opacity="0.22"/></svg>
  <svg class="scroll-foliage sf-right" data-sf-speed="110" data-sf-rot="-12" data-sf-scale="1.16" viewBox="0 0 130 220" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M122 214C96 154 92 92 102 8" opacity="0.62"/><path d="M100 156c-28-12-56-8-80-26 26 22 48 30 80 26Z" fill="currentColor" opacity="0.26"/><path d="M98 108c-26-20-52-20-76-44 20 26 44 42 76 44Z" fill="currentColor" opacity="0.22"/><path d="M102 58c-20-20-40-32-58-48 14 26 32 42 58 48Z" fill="currentColor" opacity="0.2"/></svg>
  <svg class="scroll-foliage sf-petal-a" data-sf-speed="180" data-sf-rot="140" data-sf-x="-42" viewBox="0 0 32 32" fill="currentColor"><path d="M16 2c6 6 10 12 0 28C6 14 10 8 16 2Z" opacity="0.72"/></svg>
  <svg class="scroll-foliage sf-petal-b" data-sf-speed="-150" data-sf-rot="-120" data-sf-x="54" viewBox="0 0 32 32" fill="currentColor"><path d="M16 2c7 5 9 13 0 28C7 15 9 7 16 2Z" opacity="0.68"/></svg>
  <span class="gold-mote" style="left:7%;width:6px;height:6px;animation-duration:18s;animation-delay:-2s;"></span>
  <span class="gold-mote" style="left:16%;width:4px;height:4px;animation-duration:24s;animation-delay:-9s;"></span>
  <span class="gold-mote" style="left:28%;width:5px;height:5px;animation-duration:21s;animation-delay:-5s;"></span>
  <span class="gold-mote" style="left:41%;width:7px;height:7px;animation-duration:26s;animation-delay:-14s;"></span>
  <span class="gold-mote" style="left:54%;width:4px;height:4px;animation-duration:19s;animation-delay:-3s;"></span>
  <span class="gold-mote" style="left:67%;width:6px;height:6px;animation-duration:23s;animation-delay:-11s;"></span>
  <span class="gold-mote" style="left:76%;width:5px;height:5px;animation-duration:20s;animation-delay:-7s;"></span>
  <span class="gold-mote" style="left:88%;width:7px;height:7px;animation-duration:25s;animation-delay:-15s;"></span>
  <span class="gold-mote" style="left:94%;width:4px;height:4px;animation-duration:17s;animation-delay:-6s;"></span>
  <span class="gold-mote" style="left:33%;width:4px;height:4px;animation-duration:22s;animation-delay:-12s;"></span>
</div>`;

const BANNER_PARALLAX_LAYERS = `
  <svg class="parallax-layer parallax-cloud" viewBox="0 0 360 90" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M12 60c38-20 74 14 120-8s82-32 140-8 56 8 76-4"/><path d="M40 76c52-16 90 10 144-10s84-16 144-4" opacity="0.65"/></svg>
  <svg class="parallax-layer parallax-leaf-left" viewBox="0 0 140 120" fill="currentColor" aria-hidden="true"><path d="M-6 4c38 10 72 28 98 62-34-12-66-14-98-8Z" opacity="0.45"/><path d="M2 24c28 18 50 42 62 78-24-22-44-34-68-38Z" opacity="0.34"/></svg>
  <svg class="parallax-layer parallax-leaf-right" viewBox="0 0 150 124" fill="currentColor" aria-hidden="true"><path d="M156 2c-40 10-76 30-104 64 36-12 68-14 104-8Z" opacity="0.46"/><path d="M148 26c-30 20-52 44-64 80 26-22 46-36 72-40Z" opacity="0.36"/></svg>
  <svg class="parallax-layer parallax-grass" viewBox="0 0 600 40" preserveAspectRatio="none" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20 40c4-14 10-22 18-30M44 40c-2-12-6-20-12-26M110 40c8-16 14-24 22-32M220 40c4-12 8-18 14-24M330 40c-4-14-10-22-16-28M440 40c6-16 12-24 20-32M520 40c-4-12-8-20-14-26M565 40c6-14 12-20 18-28" opacity="0.58"/></svg>
`;

// Bespoke minimalist East Asian line SVG icons (16/18px, zero emojis in chrome)
const ICONS = {
  lounge: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M9.5 20v-6h5v6"/></svg>`,
  twin: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5Z"/><path d="M16 4v3M14.5 5.5h3"/></svg>`,
  vault: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6"/><path d="M6 4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>`,
  memory: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18"/><path d="M12 7c3 0 5-2 7-2-1 4-3 6-7 6"/><path d="M12 12c-3 0-5-2-7-2 1 4 3 6 7 6"/><path d="M8 21h8"/></svg>`,
  ops: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>`,
  settings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
  refresh: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7L20 14"/><path d="M20 10v4h-4"/></svg>`,
  bolt: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/></svg>`,
  mic: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`,
  compass: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="10,10 16,8 14,14 8,16"/></svg>`,
  quiet: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m16 9 5 6M21 9l-5 6"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4.5 4.5L19 7"/></svg>`,
  music: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></svg>`,
  stream: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M4 6h16M4 12h10M4 18h14"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  shield: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg>`,
  file: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H6V3Z"/><path d="M15 3v4h4M9 12h6M9 16h4"/></svg>`,
  download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m0 0-4-4m4 4 4-4"/><path d="M5 19h14"/></svg>`,
  send: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 3 3 10l7 3 3 7 8-17Z"/></svg>`,
  spark: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/></svg>`,
  sun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/></svg>`,
  lock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 1 1 8 0v3"/></svg>`,
  radar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12 18 6"/></svg>`,
  calendar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/></svg>`,
  globe: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>`,
};

const FONT_LINKS = `
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${FAVICON_SVG}" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <meta name="theme-color" content="#16684E" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="default" />
  <meta name="apple-mobile-web-app-title" content="Fabric HQ" />
  <link rel="apple-touch-icon" href="/icon-192.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500&family=Instrument+Serif:ital@0;1&family=Space+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js"></script>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.10/dist/katex.min.css" />
  <script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.10/dist/katex.min.js"></script>
  <script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.10/dist/contrib/auto-render.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.min.js"></script>
  <script defer src="https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js"></script>
  <script defer src="https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/ScrollTrigger.min.js"></script>
`;

export function renderSignInHtml(): string {
  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>Fabric HQ — Imperial Jade &amp; Porcelain Studio</title>
  ${FONT_LINKS}
  <style>${SUNDAY_STUDIO_CSS}</style>
</head>
<body>
  ${ATMOSPHERE_HTML}
  <div class="signin-wrap">
    <div class="signin-card">
      ${CORNER_SVG("tl")}
      ${CORNER_SVG("tr")}
      ${CORNER_SVG("bl")}
      ${CORNER_SVG("br")}
      <div class="signin-medallions">
        ${MEDALLION("motif-lotus", "Porcelain Lotus Medallion", "lg")}
        <div class="signin-art">
          <img src="/api/dashboard?asset=companion&v=${ASSET_VER}" alt="Porcelain Tiger Medallion" onerror="this.style.display='none'" />
        </div>
        ${MEDALLION("motif-compass", "Gilded Celestial Armillary", "lg")}
      </div>
      <div class="kicker" style="margin-bottom:8px;">Aristotelian Digital Twin Console</div>
      <h1 class="display-font" style="font-size:44px; line-height:1.05; display:flex; align-items:center; justify-content:center; gap:10px;">
        <span>Fabric HQ</span><span class="hanko-seal hanko-seal-lg" title="Fabric Seal">織</span>
      </h1>
      <p style="color:var(--muted); margin:10px 0 26px; font-size:13.5px; line-height:1.6;">
        Imperial Jade, Kintsugi Gold &amp; White Porcelain sanctuary. Zero secrets in your browser — encrypted 30-day session cookie.
      </p>

      <div class="stack" style="gap:12px;">
        <button id="btnTelegramLogin" class="btn-peri" style="width:100%; padding:12px 18px;">
          ${ICONS.send}<span>1-Tap Sign In via Telegram</span>
        </button>
        <div id="tgPollStatus" style="font-size:12px; color:var(--muted); min-height:16px;"></div>

        <div class="porcelain-divider" style="margin:2px 0;">
          <span class="kicker" style="color:var(--muted); font-size:10px;">or passphrase</span>
        </div>

        <form id="passphraseForm" class="stack" style="gap:10px;">
          <input id="passphraseInput" type="password" placeholder="Operator passphrase" autocomplete="current-password" />
          <button type="submit" class="btn-butter" style="width:100%; padding:11px 18px;">Enter Studio</button>
        </form>
        <div id="signinError" style="color:var(--danger); font-size:12.5px; min-height:16px;"></div>
      </div>

      <div style="margin-top:20px; padding-top:14px; border-top:1px solid var(--glaze-line); display:flex; justify-content:center;">
        <button id="btnThemeToggle" class="btn-ghost btn-sm" type="button">Jade Lacquer</button>
      </div>
    </div>
  </div>
  <script>${SIGNIN_CLIENT_JS}</script>
</body>
</html>`;
}

export function renderMissionControlHtml(): string {
  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>Fabric HQ — Imperial Jade &amp; Porcelain Console</title>
  ${FONT_LINKS}
  <style>${SUNDAY_STUDIO_CSS}</style>
</head>
<body>
  ${ATMOSPHERE_HTML}
  <div class="app-shell">
    <!-- Persistent Left Sidebar -->
    <aside class="sidebar">
      <div class="brand-row">
        <div id="companionOrb" class="companion-orb" role="button" tabindex="0" title="Click for a studio reflection">
          <img src="/api/dashboard?asset=companion&v=${ASSET_VER}" alt="Guardian Tiger Medallion" onerror="this.style.display='none'" />
        </div>
        <div id="companionWhisper" class="companion-whisper" aria-live="polite"></div>
        <div>
          <div class="brand-title">Fabric HQ <span class="hanko-seal" style="width:20px;height:20px;font-size:11px;">織</span></div>
          <div class="brand-sub">Jade &amp; Gold Studio</div>
        </div>
      </div>

      <nav class="nav-list" id="sidebarNav" aria-label="Workspaces">
        <div class="nav-group-label">Sanctuary</div>
        <button class="nav-item active" data-ws="overview">${ICONS.lounge}<span>Lounge</span><span class="nav-seal">織</span></button>
        <button class="nav-item" data-ws="twin">${ICONS.twin}<span>Digital Twin</span><span class="nav-seal">双</span></button>
        <button class="nav-item" data-ws="knowledge">${ICONS.vault}<span>Knowledge Vault</span><span class="nav-seal">蔵</span></button>
        <div class="nav-group-label" style="margin-top:10px;">Continuity</div>
        <button class="nav-item" data-ws="memory">${ICONS.memory}<span>Memory &amp; Journey</span><span class="nav-seal">記</span></button>
        <button class="nav-item" data-ws="ops">${ICONS.ops}<span>Ops &amp; Logs</span><span class="nav-seal">律</span></button>
        <button class="nav-item" data-ws="settings">${ICONS.settings}<span>Settings &amp; Access</span><span class="nav-seal">設</span></button>
      </nav>

      <div class="sidebar-footer">
        <button id="btnFieldManual" class="btn-sm btn-ghost" style="width:100%; justify-content:flex-start;" type="button">
          ${ICONS.file}<span>Field Manual</span>
        </button>
        <a href="/docs" target="_blank" rel="noopener" class="btn btn-sm btn-ghost" style="width:100%; justify-content:flex-start;">
          ${ICONS.vault}<span>Architecture Docs (/docs)</span>
        </a>
        <button id="btnSidebarTour" class="btn-sm btn-ghost" style="width:100%; justify-content:flex-start;" type="button">
          ${ICONS.compass}<span>Studio Tour (15 stops)</span>
        </button>
        <button id="btnCmdPalette" class="btn-sm" style="width:100%; justify-content:space-between;">
          <span style="display:inline-flex;align-items:center;gap:7px;">${ICONS.search}<span>Search &amp; Jump</span></span>
          <code style="font-size:10.5px; color:var(--gold);">⌘K</code>
        </button>
        <div class="row" style="justify-content:space-between; gap:6px;">
          <button id="btnThemeToggle" class="btn-ghost btn-sm" type="button">Jade Lacquer</button>
          <button id="btnLogout" class="btn-ghost btn-sm" type="button">Sign out</button>
        </div>
      </div>
    </aside>

    <!-- Main Content -->
    <main class="main-area">
      <div class="topbar">
        <div class="row" style="gap:10px;">
          <span class="status-pill"><span id="cloudDot" class="status-dot"></span><span id="cloudStatusText">Cloud Brain</span></span>
          <span id="signalPill" class="chip butter">Checking pulse…</span>
        </div>
        <div class="topbar-actions">
          <button id="btnInstallPwa" class="btn-sm btn-matcha" style="display:none;">${ICONS.download}<span>Install App</span></button>
          <button id="btnStartTour" class="btn-sm" type="button">${ICONS.compass}<span>Studio Tour</span></button>
          <button id="btnRefreshActive" class="btn-sm">${ICONS.refresh}<span>Refresh</span></button>
          <button id="btnTopCmd" class="btn-sm btn-butter">${ICONS.search}<span>⌘K</span></button>
        </div>
      </div>

      <!-- 1. LOUNGE (Command Center) -->
      <section id="ws-overview" class="workspace-pane active">
        <div class="hero-banner">
          <img class="bg-art" data-scroll-zoom="1.15" src="/api/dashboard?asset=lounge-banner&v=${ASSET_VER}" alt="Porcelain Tiger beneath ancient pine and bamboo" onerror="this.style.display='none'" />
          ${BANNER_PARALLAX_LAYERS}
          ${CORNER_SVG("tl")}
          ${CORNER_SVG("tr")}
          ${CORNER_SVG("bl")}
          ${CORNER_SVG("br")}
          <div class="hero-overlay"></div>
          <div class="hero-content">
            <div class="row" style="gap:8px;">
              <span class="hanko-seal">織</span>
              <span class="kicker">Daily Equilibrium · 4F Vector</span>
            </div>
            <h1 id="heroGreeting" class="hero-greeting">Good morning, Operator</h1>
            <p id="heroSub" class="hero-sub">Quiet brush, grounded focus, deliberate leverage. Your Aristotelian Digital Twin is standing by.</p>
            <div class="row" style="margin-top:6px;">
              <button class="btn-peach btn-sm" data-act="silence_60">${ICONS.quiet}<span>Silence 1h</span></button>
              <button class="btn-matcha btn-sm" data-act="voice_preview">${ICONS.mic}<span>Test Voice</span></button>
              <button class="btn-butter btn-sm" data-act="ooda_dry_run">${ICONS.compass}<span>Dry-Run OODA</span></button>
            </div>
          </div>
        </div>

        <div class="grid-4" id="overviewKpis">
          <div class="kpi-card">
            <div class="kpi-top"><div class="row" style="gap:6px;"><div class="kicker">Focus Today</div><button type="button" class="help-btn" data-help="Logged 4F focus hours since midnight IST (Asia/Kolkata) plus any calendar focus blocks & active timer.">?</button></div>${MEDALLION("motif-lantern", "Temple Pavilion", "sm")}</div>
            <div id="kpiTodayFocus" class="kpi-num">—</div>
            <div class="kpi-label" id="kpiTodayTrades">0 trades logged</div>
            <div class="kpi-hint" id="kpiTodayCalHint">IST day boundary</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><div class="row" style="gap:6px;"><div class="kicker">7-Day Horizon</div><button type="button" class="help-btn" data-help="Rolling 7-day total of logged focus hours and grounded facts acquired across trades.">?</button></div>${MEDALLION("motif-mountain", "Kintsugi Jade Peaks", "sm")}</div>
            <div id="kpiWeekFocus" class="kpi-num">—</div>
            <div class="kpi-label" id="kpiWeekFacts">0 facts acquired</div>
            <div class="kpi-hint">Rolling 7-day output</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><div class="row" style="gap:6px;"><div class="kicker">Vitality Delta</div><button type="button" class="help-btn" data-help="Average energy change per session on a -5 (depleted) to +5 (energized) Aristotelian scale.">?</button></div>${MEDALLION("motif-teacup", "Celadon Bamboo Grove", "sm")}</div>
            <div id="kpiEnergy" class="kpi-num">—</div>
            <div class="kpi-label">moving average</div>
            <div class="kpi-hint">-5 to +5 energy scale</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><div class="row" style="gap:6px;"><div class="kicker">Voice Channel</div><button type="button" class="help-btn" data-help="Controls spoken Deepgram Aura audio briefings sent alongside Telegram reports.">?</button></div>${MEDALLION("motif-bell", "Crescent Moon Chime", "sm")}</div>
            <div id="kpiVoice" class="kpi-num">ON</div>
            <div class="between"><span class="kpi-label">Telegram Audio</span><button id="btnToggleVoiceQuick" class="btn-sm" style="padding:3px 10px;">Toggle</button></div>
            <div class="kpi-hint">Deepgram Aura-1 TTS</div>
          </div>
        </div>

        <div class="grid-2">
          <div id="loungeQuickLogCard" class="card card-accent-top">
            ${CORNER_SVG("tr")}
            <div class="card-title">
              <div class="card-title-left">${MEDALLION("motif-brush", "Calligraphy Scrolls", "")}<h3>Quick 4F Logger</h3></div>
              <span class="chip peach" id="focusTimerChip">Idle</span>
            </div>
            <form id="quickLogForm" class="row">
              <input id="quickLogInput" type="text" placeholder="e.g. B1 F1 J15 or Shipped auth flow" style="flex:1; min-width:180px;" />
              <button type="submit" class="btn-matcha">${ICONS.check}<span>Log</span></button>
            </form>
            <div class="row" style="margin-top:10px; gap:6px;">
              <button type="button" class="btn-sm" data-quickpreset="30m Focus Sprint|0.5">+30m Focus</button>
              <button type="button" class="btn-sm" data-quickpreset="Deep Work Block|1">+1h Deep Work</button>
              <button type="button" class="btn-sm" data-quickpreset="Focused Study Block|0.75">+45m Study</button>
              <button type="button" id="btnFocusTimerToggle" class="btn-sm btn-peri">${ICONS.ops}<span>Start Focus Timer</span></button>
            </div>
            <div id="voicePlayerWrap" style="margin-top:14px; display:none;">
              <div class="row" style="justify-content:space-between; margin-bottom:6px;">
                <span class="chip butter" id="voiceProviderBadge">deepgram-aura-1</span>
              </div>
              <audio id="voicePreviewAudio" controls style="width:100%; height:36px;"></audio>
            </div>
          </div>

          <div class="card card-accent-top">
            ${CORNER_SVG("tr")}
            <div class="card-title">
              <div class="card-title-left">${MEDALLION("motif-seal", "Guardian Tiger Crest", "")}<h3>Night Shift &amp; Quiet Controls</h3></div>
              <span class="chip peri" id="nightModeBadge">pending</span>
            </div>
            <div class="row">
              <button class="btn-sm btn-matcha" data-ns="approve">${ICONS.check}<span>Approve Night Shift</span></button>
              <button class="btn-sm" data-ns="swap">${ICONS.refresh}<span>Swap Quest</span></button>
              <button class="btn-sm" data-ns="rest">${ICONS.twin}<span>Rest Tonight</span></button>
              <button class="btn-sm" data-act="silence_30">Silence 30m</button>
              <button class="btn-sm" data-act="silence_120">Silence 2h</button>
            </div>
          </div>
        </div>

        ${DIVIDER_HTML}

        <div class="grid-2">
          <div id="loungeStreamCard" class="card">
            <div class="card-title">
              <div class="card-title-left">${MEDALLION("motif-koi", "Celadon Koi Ripples", "")}<h3>Unified Activity Stream</h3></div>
              <span class="chip matcha">Live</span>
            </div>
            <div class="row" id="streamFilters" style="margin-bottom:10px; gap:6px;">
              <button type="button" class="chip chip-filter active" data-sfilt="all">All</button>
              <button type="button" class="chip chip-filter" data-sfilt="trade">Trades</button>
              <button type="button" class="chip chip-filter" data-sfilt="cloud">Twin</button>
              <button type="button" class="chip chip-filter" data-sfilt="cron">Crons</button>
              <button type="button" class="chip chip-filter" data-sfilt="music">Music</button>
            </div>
            <div id="activityStream" class="stack" style="gap:10px;">Loading stream…</div>
          </div>
          <div class="card">
            <div class="card-title">
              <div class="card-title-left">${MEDALLION("motif-compass", "Gilded Celestial Compass", "")}<h3>FabricPipe &amp; Schedule</h3></div>
              <span id="ambientMoodChip" class="chip butter">—</span>
            </div>
            <div id="overviewMusicCal" class="stack" style="gap:10px;">Loading…</div>
          </div>
        </div>

        ${DIVIDER_HTML}

        <div id="portfolioTelemetryCard" class="card card-accent-top">
          ${CORNER_SVG("tr")}
          <div class="card-title">
            <div class="card-title-left">${MEDALLION("motif-compass", "Portfolio Telemetry", "sm")}<h3>Portfolio Telemetry</h3><button type="button" class="help-btn" data-help="Private visitor telemetry from holy-script.github.io (Firestore daily rollups, zero raw IPs, bot-filtered).">?</button></div>
            <span id="portfolioTelemetryBadge" class="chip peri">Private · 7d / 30d</span>
          </div>
          <div id="portfolioTelemetryBody" class="stack" style="gap:10px;">
            <div style="color:var(--muted);">Loading portfolio telemetry…</div>
          </div>
          <details style="margin-top:12px; border-top:1px solid var(--border, rgba(22,104,78,0.14)); padding-top:10px;">
            <summary style="cursor:pointer; font-size:12px; font-weight:600; color:var(--muted); user-select:none;">What&apos;s Tracked &amp; Where to View</summary>
            <div class="grid-2" style="gap:8px; margin-top:10px; font-size:12px; line-height:1.5;">
              <div class="list-item">
                <div class="between" style="margin-bottom:4px;">
                  <strong>Layer 1 — Fabric (Live Here)</strong>
                  <span class="chip matcha">Firestore Rollups</span>
                </div>
                <div style="color:var(--muted);">
                  <div><strong>Events:</strong> <code>page_view</code> (route, geo, referrer, <code>?ref=</code>, UTM, theme, readerLens, viewport), <code>section_dwell</code> (active visible reading time), <code>scroll_depth</code> (25/50/75/100%).</div>
                  <div style="margin-top:4px;"><strong>10 Intent Clicks:</strong> <code>resume_download</code>, <code>contact_live_open</code>, <code>contact_live_submit</code>, <code>email_copy</code>, <code>case_study_open</code>, <code>reader_lens_switch</code>, <code>lab_demo_interact</code>, <code>external_github</code>, <code>external_linkedin</code>, <code>external_devpost</code>.</div>
                  <div style="margin-top:4px;"><strong>Telegram Lead Radar:</strong> Alerts on <code>?ref=</code> landing, <code>resume_download</code>, or &ge;3 intent clicks (30m cooldown; quiet hours 23:00–08:00 IST) + contact form <code>sessionContext</code>.</div>
                </div>
              </div>
              <div class="list-item">
                <div class="between" style="margin-bottom:4px; gap:6px; flex-wrap:wrap;">
                  <strong>Layer 2 — PostHog EU (Optional)</strong>
                  <div class="row" style="gap:4px;">
                    <a href="${getPostHogAppUrl()}" target="_blank" rel="noopener noreferrer" class="chip peri" style="text-decoration:none;">Open PostHog EU ↗</a>
                    <a href="${getClarityAppUrl()}" target="_blank" rel="noopener noreferrer" class="chip butter" style="text-decoration:none;">Open Clarity ↗</a>
                  </div>
                </div>
                <div style="color:var(--muted);">
                  <div>In-app Heatmaps / Clickmaps / Scrollmaps (3 free pages), Autocapture (dead/rage clicks), Web Analytics, Web Vitals &amp; conversion funnels.</div>
                  <div style="margin-top:4px;">Optional desktop Session Replay enabled via <code>NEXT_PUBLIC_POSTHOG_REPLAY=1</code>.</div>
                </div>
              </div>
            </div>
            <div class="list-item" style="margin-top:8px; font-size:12px; line-height:1.5;">
              <div class="between" style="margin-bottom:4px; gap:6px; flex-wrap:wrap;">
                <strong>Layer 3 — Microsoft Clarity (Unlimited All-Pages Heatmaps · $0 forever · Cookieless)</strong>
                <a href="${getClarityAppUrl()}" target="_blank" rel="noopener noreferrer" class="chip butter" style="text-decoration:none;">Open Clarity Dashboard ↗</a>
              </div>
              <div style="color:var(--muted);">
                Unlimited click/scroll/area heatmaps, dead/rage clicks, quick backs, and all 10 <code>trackIntent</code> Smart Events across every route on <code>holy-script.github.io</code>, tagged with <code>theme</code>, <code>reader_lens</code>, and <code>?ref=</code>. Runs in cookieless Consent API v2 mode (<code>ad_Storage: denied</code>, <code>analytics_Storage: denied</code>, <code>data-clarity-mask="true"</code> on contact inputs).
              </div>
            </div>
          </details>
        </div>
      </section>

      <!-- 2. DIGITAL TWIN -->
      <section id="ws-twin" class="workspace-pane">
        <div id="twinDeckBanner" class="ws-art-banner indigo">
          <img class="ws-bg" data-scroll-zoom="1.14" src="/api/dashboard?asset=nightshift-moon&v=${ASSET_VER}" alt="White crane under crescent moon" onerror="this.style.display='none'" />
          ${BANNER_PARALLAX_LAYERS}
          ${CORNER_SVG("tl")}
          ${CORNER_SVG("br")}
          <div class="ws-art-overlay"></div>
          <div class="ws-art-content">
            <div class="row" style="gap:8px;">
              <span class="hanko-seal">双</span>
              <span class="kicker">Autonomous Night Shift · Cortex</span>
              <span id="twinNightModeBadge" class="chip butter" style="background:rgba(235,200,110,0.16); color:#F3D98C; border-color:rgba(235,200,110,0.45);">pending</span>
              <button type="button" class="help-btn" data-help="The Digital Twin is your always-on Cloudflare Durable Object agent that runs overnight quests, OODA checks, and dream memory consolidation.">?</button>
            </div>
            <h2>Digital Twin Deck</h2>
            <div class="ws-banner-sub">Overnight quests, dialectical approvals, provider quotas &amp; path-jailed brain files.</div>
            <div class="row" style="margin-top:4px;">
              <button class="btn-sm btn-matcha" data-ns="approve">${ICONS.check}<span>Approve</span></button>
              <button class="btn-sm" data-ns="swap" style="background:rgba(17,28,25,0.88); color:#F4F1E8; border-color:rgba(235,200,110,0.42);">Swap</button>
              <button class="btn-sm" data-ns="rest" style="background:rgba(17,28,25,0.88); color:#F4F1E8; border-color:rgba(235,200,110,0.42);">Rest</button>
              <button class="btn-sm" data-act="ooda_dry_run" style="background:rgba(17,28,25,0.88); color:#F4F1E8; border-color:rgba(235,200,110,0.42);">${ICONS.compass}<span>OODA</span></button>
              <button type="button" class="help-btn" data-help="OODA Dry-Run simulates one Observe-Orient-Decide-Act tick without sending Telegram alerts or changing state.">?</button>
              <button id="btnTwinToggleVoice" class="btn-sm" style="background:rgba(17,28,25,0.88); color:#F4F1E8; border-color:rgba(235,200,110,0.42);">${ICONS.mic}<span>Voice</span></button>
              <button class="btn-sm btn-butter" data-act="dream_run">${ICONS.spark}<span>Run Dream</span></button>
              <button type="button" class="help-btn" data-help="Dream Consolidation reviews recent trades, quests, and commits to synthesize new graph synapses and /memory/dream-latest.md.">?</button>
            </div>
          </div>
        </div>

        <div id="twinReportReader" class="report-reader">
          ${CORNER_SVG("tl")}
          ${CORNER_SVG("tr")}
          ${CORNER_SVG("bl")}
          ${CORNER_SVG("br")}
          <div class="between">
            <div class="row" style="gap:12px;">
              ${MEDALLION("motif-seal", "Morning Debrief Seal", "lg")}
              <div>
                <div class="kicker">Debrief Dispatch</div>
                <h3 class="display-font" style="font-size:26px; line-height:1.1;">Morning &amp; Overnight Report Reader</h3>
                <div style="font-size:12px; color:var(--muted);" id="twinReportMeta">Full un-truncated Digital Twin debrief &amp; actions</div>
              </div>
            </div>
            <div class="row">
              <button id="btnTwinLoadMorning" class="btn-sm btn-peri">${ICONS.sun}<span>Morning Report</span></button>
              <button id="btnTwinLoadNight" class="btn-sm btn-butter">${ICONS.twin}<span>Night Shift</span></button>
              <button class="btn-sm" data-act="twin_trigger_night_shift_dry">Preview Modal</button>
              <button class="btn-sm" data-act="twin_trigger_morning_dry">Preview AM</button>
              <button id="btnTwinSpeakReport" class="btn-sm" data-act="voice_preview">${ICONS.mic}<span>Listen</span></button>
            </div>
          </div>
          <div id="twinReportBody" class="report-reader-body md-rendered">Select <strong>Morning Report</strong> or <strong>Night Shift</strong> above to read the full formatted report here.</div>
          <div class="row" style="margin-top:18px; border-top:1px solid var(--glaze-line); padding-top:14px;">
            <button class="btn-sm btn-matcha" data-rfb="useful">${ICONS.check}<span>Useful</span></button>
            <button class="btn-sm" data-rfb="deeper">${ICONS.search}<span>Go Deeper</span></button>
            <button class="btn-sm" data-rfb="pivot">Pivot</button>
            <button class="btn-sm btn-peach" id="btnTwinRunTopQuest">Run Step</button>
          </div>
        </div>

        <div class="grid-2">
          <div id="twinQuestBoardCard" class="card">
            <div class="card-title">
              <div class="card-title-left">${MEDALLION("motif-lotus", "Porcelain Lotus", "sm")}<h3>Autonomous Quest Board</h3></div>
              <button id="btnNewQuest" class="btn-sm btn-peach">${ICONS.plus}<span>Quest</span></button>
            </div>
            <div id="twinQuests" class="stack" style="gap:10px;">Loading quests…</div>
          </div>
          <div class="stack">
            <div class="card">
              <div class="card-title">
                <div class="card-title-left">${MEDALLION("motif-mountain", "Quota Peaks", "sm")}<h3>5-Provider Quota Radar</h3><button type="button" class="help-btn" data-help="Tracks free-tier and daily utilization across Gemini, Groq, OpenRouter, Deepgram, and QStash so your Twin never hits hard limits.">?</button></div>
                <span id="quotaSummaryChip" class="chip butter">—</span>
              </div>
              <div id="twinQuotas" class="stack" style="gap:12px;">Loading quotas…</div>
            </div>
            <div class="card">
              <div class="card-title">
                <div class="card-title-left">${ICONS.shield}<h3>HITL Approval Queue</h3><button type="button" class="help-btn" data-help="Human-In-The-Loop approvals: high-impact autonomous proposals wait here for your explicit Approve or Reject click.">?</button></div>
              </div>
              <div id="twinApprovals" class="stack" style="gap:10px;">No pending approvals.</div>
            </div>
          </div>
        </div>

        <div class="grid-2">
          <div id="twinBrainFilesCard" class="card">
            <div class="card-title">
              <div class="card-title-left">${MEDALLION("motif-brush", "Brain Files Brush", "sm")}<h3>Brain Files &amp; Editor</h3></div>
              <div class="seg-toggle" id="editorModeToggle">
                <button type="button" class="active" data-edmode="preview">Preview</button>
                <button type="button" data-edmode="split">Split</button>
                <button type="button" data-edmode="raw">Raw Edit</button>
              </div>
            </div>
            <div id="workspaceFilesList" class="row" style="margin-bottom:10px;"></div>
            <div id="workspaceEditorStatus" style="font-size:12px; color:var(--muted); margin-bottom:8px;">Select a file above to read formatted Markdown or edit.</div>
            <div id="workspaceEditorWrap">
              <div id="workspaceEditorPreview" class="md-preview-box md-rendered"><span style="color:var(--muted);">Formatted Markdown preview appears here when you select a Brain File.</span></div>
              <textarea id="workspaceEditorArea" rows="11" style="width:100%; display:none;" placeholder="# Select /constitution.md, /sops/ooda.md, /memory/dream-latest.md..."></textarea>
            </div>
            <div class="row" style="margin-top:10px; justify-content:flex-end;">
              <button id="btnSaveWorkspaceFile" class="btn-matcha btn-sm">${ICONS.check}<span>Save File</span></button>
            </div>
          </div>
          <div class="card">
            <div class="card-title">
              <div class="card-title-left">${ICONS.spark}<h3>Hermes Skills &amp; Recent OODA</h3><button type="button" class="help-btn" data-help="Reusable Cloud Brain playbooks (/skills/*.md) curated nightly by Dream consolidation: experiment → proven → archived. Click any skill chip to inspect its full Markdown playbook.">?</button></div>
            </div>
            <div style="font-size:12px; color:var(--muted); margin:-6px 0 10px;">Reusable Cloud Brain playbooks curated nightly (<code>experiment</code> → <code>proven</code> → <code>archived</code>). Click any chip to view its playbook.</div>
            <div id="twinSkills" class="row" style="margin-bottom:12px;"></div>
            <div id="twinLogs" class="stack" style="gap:8px; max-height:280px; overflow-y:auto;">Loading logs…</div>
          </div>
        </div>
      </section>

      <!-- 3. KNOWLEDGE VAULT -->
      <section id="ws-knowledge" class="workspace-pane">
        <div class="ws-art-banner">
          <img class="ws-bg" data-scroll-zoom="1.14" src="/api/dashboard?asset=vault-emblem&v=${ASSET_VER}" alt="Calligraphy scrolls, lotus, and plum blossoms" onerror="this.style.display='none'" />
          ${BANNER_PARALLAX_LAYERS}
          ${CORNER_SVG("tl")}
          ${CORNER_SVG("br")}
          <div class="ws-art-overlay"></div>
          <div class="ws-art-content">
            <div class="row" style="gap:8px;">
              <span class="hanko-seal">蔵</span>
              <span class="kicker">Curated Corpus · 3,840+ Artifacts</span>
            </div>
            <h2>Knowledge Vault</h2>
            <div class="ws-banner-sub">Saved reels, Notion live notes &amp; 3D Exploratory Skill Tree Constellation.</div>
            <div class="row" style="margin-top:4px;">
              <button id="btnKbModeCards" class="btn-sm btn-peri" aria-pressed="true">Reels &amp; Cards</button>
              <button id="btnKbModeGraph" class="btn-sm" aria-pressed="false">3D Skill Tree</button>
              <button id="btnKbModeGraphList" class="btn-sm" aria-pressed="false">Bi-Temporal Graph</button>
            </div>
          </div>
        </div>

        <div id="kbCardsPane" class="stack">
          <div id="kbControlsCard" class="card">
            <div class="row" style="margin-bottom:12px;">
              ${MEDALLION("motif-lotus", "Knowledge Lotus", "sm")}
              <input id="kbSearchInput" type="text" placeholder="Search Notion pages, reels, concepts, tags…" style="flex:1; min-width:220px;" />
              <button id="btnKbSearch" class="btn-peach btn-sm">${ICONS.search}<span>Search</span></button>
              <span id="kbResultCount" class="chip butter">—</span>
            </div>
            <div class="between" style="gap:10px;">
              <div class="row" id="kbQuadrantFilters">
                <button class="chip chip-filter active" data-quad="">All</button>
                <button class="chip chip-filter" data-quad="Focus">Focus</button>
                <button class="chip chip-filter" data-quad="Facts">Facts</button>
                <button class="chip chip-filter" data-quad="Funds">Funds</button>
                <button class="chip chip-filter" data-quad="Feedback">Feedback</button>
              </div>
              <div class="row" id="kbSourceFilters">
                <button class="chip chip-filter active" data-kbsource="all">All Sources</button>
                <button class="chip chip-filter" data-kbsource="notion">Notion Live</button>
                <button class="chip chip-filter" data-kbsource="graph">Graph / Firestore</button>
              </div>
            </div>
          </div>
          <div id="kbResultsGrid" class="grid-3">Loading vault…</div>
        </div>

        <div id="kbGraphPane" class="card" style="display:none;">
          <div class="card-title" style="flex-wrap:wrap; gap:10px;">
            <div class="card-title-left">
              ${ICONS.globe}
              <h3>3D Exploratory Skill Tree &amp; Constellation</h3>
              <span id="skillTreeCountChip" class="chip butter">25 nodes</span>
            </div>
            <div class="row" style="gap:6px;">
              <div class="seg-toggle" id="kbGraphSubToggle">
                <button type="button" class="active" data-gsub="3d">3D Skill Tree</button>
                <button type="button" data-gsub="list">Bi-Temporal List</button>
              </div>
              <button type="button" id="btnSeedGraphNodes" class="btn-sm btn-butter">Sync 25 Seed Nodes</button>
              <button type="button" id="btnAddGraphNode" class="btn-sm btn-matcha">${ICONS.plus}<span>Add Node</span></button>
            </div>
          </div>
          <div class="row" id="skillTreeBranchFilters" style="margin-bottom:12px; gap:6px;">
            <button type="button" class="chip chip-filter active" data-stbranch="all">All Branches</button>
            <button type="button" class="chip chip-filter" data-stbranch="systems">Systems &amp; Build</button>
            <button type="button" class="chip chip-filter" data-stbranch="academy">Academy &amp; Mind</button>
            <button type="button" class="chip chip-filter" data-stbranch="vitality">Vitality &amp; Rituals</button>
            <button type="button" class="chip chip-filter" data-stbranch="craft">Craft, Play &amp; Wonder</button>
          </div>
          <div id="kbSkillTree3DWrap" class="skilltree-shell">
            <div class="skilltree-stage" id="skillTreeStage">
              <canvas id="skillTreeCanvas"></canvas>
              <div class="skilltree-hud">
                <button type="button" id="btnStZoomIn" class="btn-sm" title="Zoom in">+</button>
                <button type="button" id="btnStZoomOut" class="btn-sm" title="Zoom out">−</button>
                <button type="button" id="btnStAutoOrbit" class="btn-sm btn-peri">Auto-Orbit: ON</button>
                <button type="button" id="btnStReset" class="btn-sm">Reset View</button>
              </div>
              <div class="skilltree-legend">
                <span><i class="st-dot" style="background:var(--gold);"></i> Core</span>
                <span><i class="st-dot" style="background:var(--jade);"></i> Proven</span>
                <span><i class="st-dot" style="background:var(--peri);"></i> Experiment</span>
              </div>
            </div>
            <div id="skillTreeInspector" class="skilltree-inspector">
              <div class="kicker">Node Inspector</div>
              <h4 class="display-font" style="font-size:22px;margin:0;">Select a star node</h4>
              <p style="margin:0;font-size:12.5px;color:var(--muted);">Drag to orbit 360°, scroll or pinch to zoom, and click any node to inspect what works, next 5-min atom, and connected habits.</p>
            </div>
          </div>
          <div id="biTemporalNodes" class="stack" style="gap:10px; display:none;">Loading graph…</div>
        </div>
      </section>

      <!-- 4. MEMORY & JOURNEY -->
      <section id="ws-memory" class="workspace-pane">
        <div class="ws-art-banner koi">
          <img class="ws-bg" data-scroll-zoom="1.14" src="/api/dashboard?asset=memory-banner&v=${ASSET_VER}" alt="Celadon bamboo stalks and koi pond" onerror="this.style.display='none'" />
          ${BANNER_PARALLAX_LAYERS}
          ${CORNER_SVG("tl")}
          ${CORNER_SVG("br")}
          <div class="ws-art-overlay"></div>
          <div class="ws-art-content">
            <div class="row" style="gap:8px;">
              <span class="hanko-seal">記</span>
              <span class="kicker">Working Memory · 6 Domains</span>
            </div>
            <h2>Memory &amp; Journey</h2>
            <div class="ws-banner-sub">Atomic commitments, durable context records &amp; active Study Decks.</div>
            <div class="row" style="margin-top:4px;">
              <button id="btnNewMemory" class="btn-peach btn-sm">${ICONS.plus}<span>Memory Record</span></button>
            </div>
          </div>
        </div>

        <div class="between" style="gap:10px;">
          <div class="row" id="memDomainTabs">
            <button class="chip chip-filter active" data-dom="">All</button>
            <button class="chip chip-filter" data-dom="ops">ops</button>
            <button class="chip chip-filter" data-dom="vitality">vitality</button>
            <button class="chip chip-filter" data-dom="study">study</button>
            <button class="chip chip-filter" data-dom="business">business</button>
            <button class="chip chip-filter" data-dom="research">research</button>
            <button class="chip chip-filter" data-dom="core">core</button>
          </div>
          <input id="memSearchInput" type="text" placeholder="Filter memory records…" style="min-width:210px;" />
        </div>
        <div id="memoryRecordsGrid" class="grid-2">Loading memory…</div>
        <div id="studyDecksCard" class="card">
          <div class="card-title">
            <div class="card-title-left">${MEDALLION("motif-brush", "Study Scrolls", "sm")}<h3>Interactive Study Decks</h3><button type="button" class="help-btn" data-help="Active-recall flashcard and MCQ quizzes backed by your IITM BS & JLPT question banks. Log completed drills directly to Lounge!">?</button></div>
          </div>
          <div id="studyDecksRow" class="grid-2" style="gap:12px;">Loading…</div>
        </div>
      </section>

      <!-- 5. OPS & LOGS -->
      <section id="ws-ops" class="workspace-pane">
        <div class="ws-art-banner ops">
          <img class="ws-bg" data-scroll-zoom="1.14" src="/api/dashboard?asset=ops-banner&v=${ASSET_VER}" alt="Gilded celestial armillary sphere above kintsugi jade peaks" onerror="this.style.display='none'" />
          ${BANNER_PARALLAX_LAYERS}
          ${CORNER_SVG("tl")}
          ${CORNER_SVG("br")}
          <div class="ws-art-overlay"></div>
          <div class="ws-art-content">
            <div class="row" style="gap:8px;">
              <span class="hanko-seal">律</span>
              <span class="kicker">Scheduler &amp; Reality Telemetry</span>
            </div>
            <h2>Ops &amp; Logs</h2>
            <div class="ws-banner-sub">Upstash QStash crons, Instagram saved reels circuit breaker &amp; sensor freshness.</div>
            <div class="row" style="margin-top:4px;">
              <button id="btnNewCron" class="btn-sm btn-butter">${ICONS.plus}<span>New Cron</span></button>
            </div>
          </div>
        </div>

        <div class="grid-2">
          <div id="opsCronsCard" class="card">
            <div class="card-title">
              <div class="card-title-left">${MEDALLION("motif-compass", "Celestial Crons", "sm")}<h3>QStash Crons &amp; Schedules</h3></div>
              <button type="button" class="help-btn" data-help="Upstash QStash fires exact-second webhooks into Fabric HQ. Daytime prompt presets send gentle nudges to Telegram without interfering with Cloud Brain's 15m OODA loop.">?</button>
            </div>
            <div id="opsQstashBanner" class="card-soft" style="font-size:12px; color:var(--muted); margin-bottom:10px;">
              <strong>QStash vs OODA:</strong> Use QStash for exact-time reminders &amp; daytime check-ins; Cloud Brain OODA handles quiet autonomous monitoring every 15m.
            </div>
            <div class="row" style="margin-bottom:12px; gap:6px;">
              <button type="button" class="btn-sm" data-cronpreset="midday">+ Midday Focus (13:30 IST)</button>
              <button type="button" class="btn-sm" data-cronpreset="afternoon">+ Afternoon Check-In (17:00 IST)</button>
              <button type="button" class="btn-sm" data-cronpreset="hydration">+ Hydration (90m)</button>
              <button type="button" class="btn-sm" data-cronpreset="evening">+ Evening 4F (21:30 IST)</button>
            </div>
            <div id="opsCronsList" class="stack" style="gap:10px;">Loading crons…</div>
          </div>
          <div class="stack">
            <div id="opsIgDropCard" class="card">
              <div class="card-title">
                <div class="card-title-left">${ICONS.refresh}<h3>Saved Reels Ingestion</h3></div>
                <span class="chip matcha">Local MacBook</span>
              </div>
              <div id="opsIgCard" class="stack" style="gap:10px;">
                <div style="font-size:12.5px; color:var(--muted); line-height:1.55;">
                  Gemini-digested incremental ingestion runs locally on your MacBook so Vercel never hits cookie blocks or timeouts. Keep <code>.reels_import_checkpoint.json</code> intact and run:
                </div>
                <div class="ops-ig-cmd" id="igLocalImportCmd">bun run scripts/import-reels.ts saved_posts.json --batch-size 15 --delay 3000</div>
                <div class="row" style="gap:6px;">
                  <button type="button" id="btnCopyIgCmd" class="btn-sm btn-butter">Copy Command</button>
                  <span style="font-size:11.5px; color:var(--muted);">Tip: add <code>--dry-run</code> first to preview</span>
                </div>
              </div>
              <details class="ops-ig-fallback" style="margin-top:12px;">
                <summary>Fallback Browser Quick-Import (no Gemini synthesis)</summary>
                <div id="igDropzone" class="dropzone" style="margin-top:10px;" role="button" tabindex="0">
                  <div style="font-weight:600; font-size:13px;">Drop <code>saved_posts.json</code> here</div>
                  <div style="font-size:11.5px; color:var(--muted); margin-top:4px;">or click to browse · client-side chunked for Vercel safety</div>
                  <input id="igFileInput" type="file" accept=".json,application/json" style="display:none;" />
                </div>
                <div id="igImportPanel" style="display:none; margin-top:10px;" class="stack">
                  <div class="between" style="font-size:12px;"><span id="igImportSummary">0 reels ready</span><span id="igImportPct" class="mono">0%</span></div>
                  <div class="meter"><span id="igImportBar" style="width:0%;"></span></div>
                  <div class="row" style="gap:6px;">
                    <button type="button" id="btnIgImportBatch" class="btn-sm btn-matcha">Import Next Batch (15)</button>
                    <button type="button" id="btnIgImportAuto" class="btn-sm btn-butter">Auto-Import All</button>
                    <button type="button" id="btnIgImportClear" class="btn-sm btn-ghost">Clear</button>
                  </div>
                  <div id="igImportLog" style="font-size:11.5px; color:var(--muted);"></div>
                </div>
              </details>
            </div>
            <div id="opsSensorsCard" class="card">
              <div class="card-title">
                <div class="card-title-left">${MEDALLION("motif-lantern", "Sensor Lantern", "sm")}<h3>Sensor Freshness</h3></div>
                <button type="button" id="btnRefreshSensors" class="btn-sm">${ICONS.refresh}<span>Refresh Sensors</span></button>
              </div>
              <div id="opsSensorsList" class="stack" style="gap:8px;">Loading…</div>
              <div id="opsGithubSummary" style="margin-top:8px; font-size:12px; color:var(--muted);"></div>
            </div>
          </div>
        </div>
        <div class="grid-2">
          <div class="card">
            <div class="card-title">
              <div class="card-title-left">${ICONS.music}<h3>FabricPipe / Sonic Mind</h3></div>
            </div>
            <div id="opsSonicList" class="stack" style="gap:8px;">Loading…</div>
          </div>
          <div id="opsCalendarCard" class="card">
            <div class="card-title">
              <div class="card-title-left">${ICONS.calendar}<h3>Embedded Calendar &amp; Organizer</h3></div>
              <div class="row" style="gap:6px;">
                <button type="button" id="btnCalAddBlock" class="btn-sm btn-matcha">${ICONS.plus}<span>Add Block</span></button>
                <button type="button" id="btnCalOrganize" class="btn-sm btn-butter">Auto-Organize Day</button>
                <button type="button" id="btnCalEmbedToggle" class="btn-sm">Embed GCal</button>
              </div>
            </div>
            <div id="gcalEmbedWrap" style="display:none; margin-bottom:12px;">
              <iframe id="gcalEmbedFrame" title="Google Calendar" style="width:100%; height:360px; border:1px solid var(--border); border-radius:8px; background:var(--surface);"></iframe>
            </div>
            <div id="opsCalendarList" class="stack" style="gap:8px;">Loading…</div>
          </div>
        </div>
      </section>

      <!-- 6. SETTINGS & ACCESS -->
      <section id="ws-settings" class="workspace-pane">
        <div class="ws-art-banner">
          <img class="ws-bg" data-scroll-zoom="1.14" src="/api/dashboard?asset=settings-banner&v=${ASSET_VER}" alt="Jade pavilion and kintsugi gold mist landscape" onerror="this.style.display='none'" />
          ${BANNER_PARALLAX_LAYERS}
          ${CORNER_SVG("tl")}
          ${CORNER_SVG("br")}
          <div class="ws-art-overlay"></div>
          <div class="ws-art-content">
            <div class="row" style="gap:8px;">
              <span class="hanko-seal">設</span>
              <span class="kicker">Security &amp; PWA Shell</span>
            </div>
            <h2>Settings &amp; Access</h2>
            <div class="ws-banner-sub">Encrypted session cookies, upstream health matrix &amp; offline PWA install.</div>
          </div>
        </div>

        <div class="grid-2">
          <div class="card">
            <div class="card-title">
              <div class="card-title-left">${MEDALLION("motif-seal", "Session Seal", "sm")}<h3>Session &amp; Access</h3></div>
            </div>
            <div id="settingsAuthInfo" class="stack" style="gap:10px;">Loading…</div>
          </div>
          <div class="card">
            <div class="card-title">
              <div class="card-title-left">${ICONS.shield}<h3>System Health Matrix</h3></div>
            </div>
            <div id="settingsHealthInfo" class="stack" style="gap:10px;">Loading…</div>
          </div>
        </div>
        <div class="card">
          <div class="card-title">
            <div class="card-title-left">${ICONS.download}<h3>Install App (PWA)</h3></div>
            <span class="chip peri">Offline Shell + Share Sheet</span>
          </div>
          <p style="margin:0 0 12px; font-size:13.5px; color:var(--muted);">
            Install Fabric HQ to your home screen or desktop for full-screen access and Android Share Sheet capture directly into Knowledge Vault.
          </p>
          <div class="row">
            <button id="btnInstallPwaSettings" class="btn-sm btn-matcha" style="display:none;">${ICONS.download}<span>Install Fabric HQ</span></button>
            <span id="pwaInstallHint" class="chip">iOS Safari: Share → Add to Home Screen</span>
          </div>
        </div>
      </section>
    </main>
  </div>

  <!-- Mobile Bottom Tab Bar -->
  <nav class="mobile-nav" id="mobileNav" aria-label="Mobile Navigation">
    <button class="active" data-ws="overview">${ICONS.lounge}<span>Lounge</span></button>
    <button data-ws="twin">${ICONS.twin}<span>Twin</span></button>
    <button data-ws="knowledge">${ICONS.vault}<span>Vault</span></button>
    <button data-ws="memory">${ICONS.memory}<span>Memory</span></button>
    <button data-ws="ops">${ICONS.ops}<span>Ops</span></button>
    <button data-ws="settings">${ICONS.settings}<span>Setup</span></button>
  </nav>

  <!-- Generic Drawer / Modal -->
  <div id="genericModal" class="modal-backdrop">
    <div class="modal-card">
      <div class="between" style="margin-bottom:14px; padding-bottom:10px; border-bottom:1px solid var(--glaze-line);">
        <h3 id="modalTitle" class="display-font" style="font-size:26px;">Details</h3>
        <button id="btnCloseModal" class="btn-ghost btn-sm" aria-label="Close">Close</button>
      </div>
      <div id="modalBody"></div>
    </div>
  </div>

  <!-- Cmd+K Command Palette -->
  <div id="cmdPalette" class="modal-backdrop">
    <div class="modal-card" style="max-width:520px;">
      <div class="kicker" style="margin-bottom:8px;">Command Palette</div>
      <input id="cmdInput" type="text" placeholder="Jump to workspace or run action…" style="width:100%; margin-bottom:12px;" />
      <div id="cmdList" class="stack" style="gap:6px;"></div>
    </div>
  </div>

  <!-- In-App Guided Tour Overlay -->
  <div id="tourBackdrop" class="tour-backdrop"></div>
  <div id="tourCard" class="tour-card" role="dialog" aria-modal="false" aria-label="Studio Tour">
    <div class="between" style="margin-bottom:6px;">
      <span id="tourStepBadge" class="chip butter">Step 1 / 14</span>
      <button id="btnTourClose" class="btn-ghost btn-sm" type="button">Finish</button>
    </div>
    <h4 id="tourTitle" class="display-font" style="font-size:23px; margin:0 0 6px;">Welcome to Fabric HQ</h4>
    <p id="tourBody" style="margin:0 0 14px; font-size:13px; color:var(--muted); line-height:1.55;"></p>
    <div class="between">
      <button id="btnTourPrev" class="btn-sm" type="button">Back</button>
      <button id="btnTourNext" class="btn-sm btn-matcha" type="button">Next</button>
    </div>
  </div>

  <script>${CONSOLE_CLIENT_JS}</script>
</body>
</html>`;
}
