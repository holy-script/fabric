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

const FAVICON_SVG = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' rx='10' fill='%230B1210'/><rect x='5' y='5' width='54' height='54' rx='6' fill='none' stroke='%23EBC86E' stroke-width='2.2'/><path d='M20 18h24v7H28v6h13v7H28v10h-8V18z' fill='%23F4F1E8'/><rect x='40' y='40' width='12' height='12' rx='2' fill='%235CE0B2'/></svg>`;

const CORNER_SVG = (cls: string) =>
  `<svg class="corner-ornament ${cls}" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M1 19V5a4 4 0 0 1 4-4h14"/><path d="M5 14V7a2 2 0 0 1 2-2h7" opacity="0.72"/><path d="M1 10l4 2 2 4" opacity="0.55"/></svg>`;

const DIVIDER_HTML = `<div class="porcelain-divider" aria-hidden="true"><svg viewBox="0 0 56 16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M2 8h13c3 0 5-5 13-5s10 5 13 5h13"/><circle cx="28" cy="8" r="2.2" fill="currentColor" opacity="0.85"/><path d="M20 8c2.5 2.8 5 4 8 4s5.5-1.2 8-4" opacity="0.7"/></svg></div>`;

const MEDALLION = (slug: string, alt: string, size: "sm" | "" | "lg" = "") =>
  `<div class="motif-medallion${size ? " " + size : ""}"><img src="/api/dashboard?asset=${slug}&v=${ASSET_VER}" alt="${alt}" onerror="this.parentElement.style.display='none'" /></div>`;

const ATMOSPHERE_HTML = `<div id="porcelainAtmosphere" aria-hidden="true">
  <svg class="mist-wisp w1" viewBox="0 0 520 140" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M10 90c60-30 110 20 180-10s120-50 200-15 90 10 120-5"/><path d="M40 115c80-20 140 15 220-12s130-25 220-8" opacity="0.6"/></svg>
  <svg class="mist-wisp w2" viewBox="0 0 520 140" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M15 70c70-25 130 22 210-12s110-38 210-10 70 12 80 4"/></svg>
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
          <button id="btnRefreshActive" class="btn-sm">${ICONS.refresh}<span>Refresh</span></button>
          <button id="btnTopCmd" class="btn-sm btn-butter">${ICONS.search}<span>⌘K</span></button>
        </div>
      </div>

      <!-- 1. LOUNGE (Command Center) -->
      <section id="ws-overview" class="workspace-pane active">
        <div class="hero-banner">
          <img class="bg-art" src="/api/dashboard?asset=lounge-banner&v=${ASSET_VER}" alt="Porcelain Tiger beneath ancient pine and bamboo" onerror="this.style.display='none'" />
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
            <div class="kpi-top"><div class="kicker">Focus Today</div>${MEDALLION("motif-lantern", "Temple Pavilion", "sm")}</div>
            <div id="kpiTodayFocus" class="kpi-num">—</div>
            <div class="kpi-label" id="kpiTodayTrades">0 trades logged</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><div class="kicker">7-Day Horizon</div>${MEDALLION("motif-mountain", "Kintsugi Jade Peaks", "sm")}</div>
            <div id="kpiWeekFocus" class="kpi-num">—</div>
            <div class="kpi-label" id="kpiWeekFacts">0 facts acquired</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><div class="kicker">Vitality Delta</div>${MEDALLION("motif-teacup", "Celadon Bamboo Grove", "sm")}</div>
            <div id="kpiEnergy" class="kpi-num">—</div>
            <div class="kpi-label">moving average</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top"><div class="kicker">Voice Channel</div>${MEDALLION("motif-bell", "Crescent Moon Chime", "sm")}</div>
            <div id="kpiVoice" class="kpi-num">ON</div>
            <div class="between"><span class="kpi-label">Aura briefings</span><button id="btnToggleVoiceQuick" class="btn-sm" style="padding:3px 10px;">Toggle</button></div>
          </div>
        </div>

        <div class="grid-2">
          <div class="card card-accent-top">
            ${CORNER_SVG("tr")}
            <div class="card-title">
              <div class="card-title-left">${MEDALLION("motif-brush", "Calligraphy Scrolls", "")}<h3>Quick 4F Logger</h3></div>
              <span class="chip peach">Trade</span>
            </div>
            <form id="quickLogForm" class="row">
              <input id="quickLogInput" type="text" placeholder="e.g. B1 F1 J15 or Shipped auth flow" style="flex:1; min-width:180px;" />
              <button type="submit" class="btn-matcha">${ICONS.check}<span>Log</span></button>
            </form>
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
          <div class="card">
            <div class="card-title">
              <div class="card-title-left">${MEDALLION("motif-koi", "Celadon Koi Ripples", "")}<h3>Unified Activity Stream</h3></div>
              <span class="chip matcha">Live</span>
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
      </section>

      <!-- 2. DIGITAL TWIN -->
      <section id="ws-twin" class="workspace-pane">
        <div class="ws-art-banner indigo">
          <img class="ws-bg" src="/api/dashboard?asset=nightshift-moon&v=${ASSET_VER}" alt="White crane under crescent moon" onerror="this.style.display='none'" />
          ${CORNER_SVG("tl")}
          ${CORNER_SVG("br")}
          <div class="ws-art-overlay"></div>
          <div class="ws-art-content">
            <div class="row" style="gap:8px;">
              <span class="hanko-seal">双</span>
              <span class="kicker">Autonomous Night Shift · Cortex</span>
              <span id="twinNightModeBadge" class="chip butter" style="background:rgba(235,200,110,0.16); color:#F3D98C; border-color:rgba(235,200,110,0.45);">pending</span>
            </div>
            <h2>Digital Twin Deck</h2>
            <div class="ws-banner-sub">Overnight quests, dialectical approvals, provider quotas &amp; path-jailed brain files.</div>
            <div class="row" style="margin-top:4px;">
              <button class="btn-sm btn-matcha" data-ns="approve">${ICONS.check}<span>Approve</span></button>
              <button class="btn-sm" data-ns="swap" style="background:rgba(17,28,25,0.88); color:#F4F1E8; border-color:rgba(235,200,110,0.42);">Swap</button>
              <button class="btn-sm" data-ns="rest" style="background:rgba(17,28,25,0.88); color:#F4F1E8; border-color:rgba(235,200,110,0.42);">Rest</button>
              <button class="btn-sm" data-act="ooda_dry_run" style="background:rgba(17,28,25,0.88); color:#F4F1E8; border-color:rgba(235,200,110,0.42);">${ICONS.compass}<span>OODA</span></button>
              <button id="btnTwinToggleVoice" class="btn-sm" style="background:rgba(17,28,25,0.88); color:#F4F1E8; border-color:rgba(235,200,110,0.42);">${ICONS.mic}<span>Voice</span></button>
              <button class="btn-sm btn-butter" data-act="dream_run">${ICONS.spark}<span>Run Dream</span></button>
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
          <div id="twinReportBody" class="report-reader-body">Select <strong>Morning Report</strong> or <strong>Night Shift</strong> above to read the full formatted report here.</div>
          <div class="row" style="margin-top:18px; border-top:1px solid var(--glaze-line); padding-top:14px;">
            <button class="btn-sm btn-matcha" data-rfb="useful">${ICONS.check}<span>Useful</span></button>
            <button class="btn-sm" data-rfb="deeper">${ICONS.search}<span>Go Deeper</span></button>
            <button class="btn-sm" data-rfb="pivot">Pivot</button>
            <button class="btn-sm btn-peach" id="btnTwinRunTopQuest">Run Step</button>
          </div>
        </div>

        <div class="grid-2">
          <div class="card">
            <div class="card-title">
              <div class="card-title-left">${MEDALLION("motif-lotus", "Porcelain Lotus", "sm")}<h3>Autonomous Quest Board</h3></div>
              <button id="btnNewQuest" class="btn-sm btn-peach">${ICONS.plus}<span>Quest</span></button>
            </div>
            <div id="twinQuests" class="stack" style="gap:10px;">Loading quests…</div>
          </div>
          <div class="stack">
            <div class="card">
              <div class="card-title">
                <div class="card-title-left">${MEDALLION("motif-mountain", "Quota Peaks", "sm")}<h3>5-Provider Quota Radar</h3></div>
                <span id="quotaSummaryChip" class="chip butter">—</span>
              </div>
              <div id="twinQuotas" class="stack" style="gap:12px;">Loading quotas…</div>
            </div>
            <div class="card">
              <div class="card-title">
                <div class="card-title-left">${ICONS.shield}<h3>HITL Approval Queue</h3></div>
              </div>
              <div id="twinApprovals" class="stack" style="gap:10px;">No pending approvals.</div>
            </div>
          </div>
        </div>

        <div class="grid-2">
          <div class="card">
            <div class="card-title">
              <div class="card-title-left">${MEDALLION("motif-brush", "Brain Files Brush", "sm")}<h3>Brain Files &amp; Editor</h3></div>
              <span class="chip">Path-jailed</span>
            </div>
            <div id="workspaceFilesList" class="row" style="margin-bottom:10px;"></div>
            <div id="workspaceEditorStatus" style="font-size:12px; color:var(--muted); margin-bottom:8px;">Select a file above to read or edit.</div>
            <textarea id="workspaceEditorArea" rows="10" style="width:100%;" placeholder="# Select /constitution.md, /sops/ooda.md, /memory/dream-latest.md..."></textarea>
            <div class="row" style="margin-top:10px; justify-content:flex-end;">
              <button id="btnSaveWorkspaceFile" class="btn-matcha btn-sm">${ICONS.check}<span>Save File</span></button>
            </div>
          </div>
          <div class="card">
            <div class="card-title">
              <div class="card-title-left">${ICONS.spark}<h3>Hermes Skills &amp; Recent OODA</h3></div>
            </div>
            <div id="twinSkills" class="row" style="margin-bottom:12px;"></div>
            <div id="twinLogs" class="stack" style="gap:8px; max-height:280px; overflow-y:auto;">Loading logs…</div>
          </div>
        </div>
      </section>

      <!-- 3. KNOWLEDGE VAULT -->
      <section id="ws-knowledge" class="workspace-pane">
        <div class="ws-art-banner">
          <img class="ws-bg" src="/api/dashboard?asset=vault-emblem&v=${ASSET_VER}" alt="Calligraphy scrolls, lotus, and plum blossoms" onerror="this.style.display='none'" />
          ${CORNER_SVG("tl")}
          ${CORNER_SVG("br")}
          <div class="ws-art-overlay"></div>
          <div class="ws-art-content">
            <div class="row" style="gap:8px;">
              <span class="hanko-seal">蔵</span>
              <span class="kicker">Curated Corpus · 3,840+ Artifacts</span>
            </div>
            <h2>Knowledge Vault</h2>
            <div class="ws-banner-sub">Saved reels, synthesized concepts &amp; bi-temporal Cloud Graph edges.</div>
            <div class="row" style="margin-top:4px;">
              <button id="btnKbModeCards" class="btn-sm btn-peri" aria-pressed="true">Reels &amp; Cards</button>
              <button id="btnKbModeGraph" class="btn-sm" aria-pressed="false">Bi-Temporal Graph</button>
            </div>
          </div>
        </div>

        <div id="kbCardsPane" class="stack">
          <div class="card">
            <div class="row" style="margin-bottom:12px;">
              ${MEDALLION("motif-lotus", "Knowledge Lotus", "sm")}
              <input id="kbSearchInput" type="text" placeholder="Search reels, concepts, tags…" style="flex:1; min-width:220px;" />
              <button id="btnKbSearch" class="btn-peach btn-sm">${ICONS.search}<span>Search</span></button>
              <span id="kbResultCount" class="chip butter">—</span>
            </div>
            <div class="row" id="kbQuadrantFilters">
              <button class="chip active" data-quad="">All</button>
              <button class="chip" data-quad="Focus">Focus</button>
              <button class="chip" data-quad="Facts">Facts</button>
              <button class="chip" data-quad="Funds">Funds</button>
              <button class="chip" data-quad="Feedback">Feedback</button>
            </div>
          </div>
          <div id="kbResultsGrid" class="grid-3">Loading vault…</div>
        </div>

        <div id="kbGraphPane" class="card" style="display:none;">
          <div class="card-title">
            <div class="card-title-left">${ICONS.globe}<h3>Bi-Temporal Cloud Graph</h3></div>
            <span class="chip peri">Active + Superseded</span>
          </div>
          <div id="biTemporalNodes" class="stack" style="gap:10px;">Loading graph…</div>
        </div>
      </section>

      <!-- 4. MEMORY & JOURNEY -->
      <section id="ws-memory" class="workspace-pane">
        <div class="ws-art-banner koi">
          <img class="ws-bg" src="/api/dashboard?asset=memory-banner&v=${ASSET_VER}" alt="Celadon bamboo stalks and koi pond" onerror="this.style.display='none'" />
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

        <div class="row" id="memDomainTabs">
          <button class="chip active" data-dom="">All</button>
          <button class="chip" data-dom="ops">ops</button>
          <button class="chip" data-dom="vitality">vitality</button>
          <button class="chip" data-dom="study">study</button>
          <button class="chip" data-dom="business">business</button>
          <button class="chip" data-dom="research">research</button>
          <button class="chip" data-dom="core">core</button>
        </div>
        <div id="memoryRecordsGrid" class="grid-2">Loading memory…</div>
        <div class="card">
          <div class="card-title">
            <div class="card-title-left">${MEDALLION("motif-brush", "Study Scrolls", "sm")}<h3>Study Decks</h3></div>
          </div>
          <div id="studyDecksRow" class="row">Loading…</div>
        </div>
      </section>

      <!-- 5. OPS & LOGS -->
      <section id="ws-ops" class="workspace-pane">
        <div class="ws-art-banner ops">
          <img class="ws-bg" src="/api/dashboard?asset=ops-banner&v=${ASSET_VER}" alt="Gilded celestial armillary sphere above kintsugi jade peaks" onerror="this.style.display='none'" />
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
          <div class="card">
            <div class="card-title">
              <div class="card-title-left">${MEDALLION("motif-compass", "Celestial Crons", "sm")}<h3>QStash Crons &amp; Schedules</h3></div>
            </div>
            <div id="opsCronsList" class="stack" style="gap:10px;">Loading crons…</div>
          </div>
          <div class="stack">
            <div class="card">
              <div class="card-title">
                <div class="card-title-left">${ICONS.refresh}<h3>Instagram Saved Reels Sync</h3></div>
              </div>
              <div id="opsIgCard" class="stack" style="gap:10px;">Loading…</div>
            </div>
            <div class="card">
              <div class="card-title">
                <div class="card-title-left">${MEDALLION("motif-lantern", "Sensor Lantern", "sm")}<h3>Sensor Freshness</h3></div>
              </div>
              <div id="opsSensorsList" class="stack" style="gap:8px;">Loading…</div>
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
          <div class="card">
            <div class="card-title">
              <div class="card-title-left">${ICONS.calendar}<h3>Calendar Blocks</h3></div>
            </div>
            <div id="opsCalendarList" class="stack" style="gap:8px;">Loading…</div>
          </div>
        </div>
      </section>

      <!-- 6. SETTINGS & ACCESS -->
      <section id="ws-settings" class="workspace-pane">
        <div class="ws-art-banner">
          <img class="ws-bg" src="/api/dashboard?asset=settings-banner&v=${ASSET_VER}" alt="Jade pavilion and kintsugi gold mist landscape" onerror="this.style.display='none'" />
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

  <script>${CONSOLE_CLIENT_JS}</script>
</body>
</html>`;
}
