/**
 * Fabric HQ — Cozy "Sunday Studio" HTML Renderer
 *
 * Exports:
 * - renderSignInHtml(): Zero-data Sign-In Lounge shell for unauthenticated visitors
 * - renderMissionControlHtml(): Full 6-workspace authenticated Command Console
 */

import { SUNDAY_STUDIO_CSS } from "./ui-styles.js";
import { CONSOLE_CLIENT_JS, SIGNIN_CLIENT_JS } from "./ui-script.js";

const FAVICON_SVG = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' rx='16' fill='%2311151E'/><rect x='6' y='6' width='52' height='52' rx='12' fill='none' stroke='%238FB8FF' stroke-width='2' opacity='0.5'/><path d='M20 18h24v8H28v6h13v8H28v10h-8V18z' fill='%23EDEAE2'/><rect x='40' y='40' width='12' height='12' rx='3' fill='%23A6342A'/></svg>`;

const PORCELAIN_FLOURISH_SVG = `<svg class="porcelain-flourish" viewBox="0 0 120 60" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M118 4C92 4 86 24 62 24C44 24 40 12 24 12C12 12 6 20 2 28" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
  <path d="M118 14C96 14 90 36 68 36C52 36 48 26 34 26" stroke="currentColor" stroke-width="0.9" stroke-linecap="round" opacity="0.65"/>
  <circle cx="24" cy="12" r="2.2" fill="currentColor" opacity="0.7"/>
  <circle cx="68" cy="36" r="1.8" fill="currentColor" opacity="0.5"/>
  <path d="M98 4C100 10 106 12 112 12" stroke="currentColor" stroke-width="0.8" opacity="0.5"/>
</svg>`;

const FONT_LINKS = `
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${FAVICON_SVG}" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <meta name="theme-color" content="#1F4E8C" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="apple-mobile-web-app-title" content="Fabric HQ" />
  <link rel="apple-touch-icon" href="/icon-192.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;600;700&family=Fira+Code:wght@400;500&family=Instrument+Serif:ital@0;1&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
`;

export function renderSignInHtml(): string {
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>Fabric HQ — Sign-In Lounge</title>
  ${FONT_LINKS}
  <style>${SUNDAY_STUDIO_CSS}</style>
</head>
<body>
  <div class="signin-wrap">
    <div class="signin-card">
      <div class="signin-art">
        <img src="/api/dashboard?asset=companion" alt="Fabric Companion" onerror="this.style.display='none'" />
      </div>
      <h1 class="display-font" style="font-size:32px; display:flex; align-items:center; justify-content:center; gap:8px;">
        <span>Fabric HQ</span><span class="hanko-seal" title="Fabric Seal">織</span>
      </h1>
      <p style="color:var(--muted); margin:6px 0 20px; font-size:13.5px;">
        Porcelain &amp; Celadon command console. Zero secrets stored in your browser — just an encrypted 30-day session cookie.
      </p>

      <div class="stack" style="gap:10px;">
        <button id="btnTelegramLogin" class="btn-peach" style="width:100%; padding:12px;">
          <span>✈️</span><span>1-Tap Sign In via Telegram</span>
        </button>
        <div id="tgPollStatus" style="font-size:12.5px; color:var(--muted); min-height:18px;"></div>

        <div style="display:flex; align-items:center; gap:8px; color:var(--muted); font-size:11.5px; margin:2px 0;">
          <span style="flex:1; height:1px; background:var(--border);"></span>
          <span>or passphrase</span>
          <span style="flex:1; height:1px; background:var(--border);"></span>
        </div>

        <form id="passphraseForm" class="stack" style="gap:8px;">
          <input id="passphraseInput" type="password" placeholder="Operator passphrase" autocomplete="current-password" />
          <button type="submit" class="btn-peri" style="width:100%; padding:10px;">Enter Lounge</button>
        </form>
        <div id="signinError" style="color:var(--danger); font-size:12.5px; min-height:18px;"></div>
      </div>

      <div style="margin-top:16px; display:flex; justify-content:center; gap:8px;">
        <button id="btnThemeToggle" class="btn-ghost btn-sm" type="button">☀️ Porcelain Light</button>
      </div>
    </div>
  </div>
  <script>${SIGNIN_CLIENT_JS}</script>
</body>
</html>`;
}

export function renderMissionControlHtml(): string {
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>Fabric HQ — Porcelain &amp; Celadon Console</title>
  ${FONT_LINKS}
  <style>${SUNDAY_STUDIO_CSS}</style>
</head>
<body>
  <div class="app-shell">
    <!-- Persistent Left Sidebar -->
    <aside class="sidebar">
      <div class="brand-row">
        <div class="companion-orb">
          <img src="/api/dashboard?asset=companion" alt="Twin" onerror="this.style.display='none'" />
        </div>
        <div>
          <div class="brand-title" style="display:flex; align-items:center; gap:6px;">Fabric HQ <span class="hanko-seal" style="width:18px;height:18px;font-size:10px;">織</span></div>
          <div class="brand-sub">Porcelain &amp; Celadon</div>
        </div>
      </div>

      <nav class="nav-list" id="sidebarNav">
        <button class="nav-item active" data-ws="overview"><span class="nav-icon">🛋️</span><span>Lounge</span></button>
        <button class="nav-item" data-ws="twin"><span class="nav-icon">🌙</span><span>Digital Twin</span></button>
        <button class="nav-item" data-ws="knowledge"><span class="nav-icon">📚</span><span>Knowledge Vault</span></button>
        <button class="nav-item" data-ws="memory"><span class="nav-icon">🧠</span><span>Memory &amp; Journey</span></button>
        <button class="nav-item" data-ws="ops"><span class="nav-icon">⏱️</span><span>Ops &amp; Logs</span></button>
        <button class="nav-item" data-ws="settings"><span class="nav-icon">⚙️</span><span>Settings &amp; Access</span></button>
      </nav>

      <div class="sidebar-footer">
        <button id="btnCmdPalette" class="btn-sm" style="width:100%; justify-content:space-between;">
          <span>🔍 Search / Jump</span><code style="font-size:11px; color:var(--muted);">⌘K</code>
        </button>
        <div class="row" style="justify-content:space-between;">
          <button id="btnThemeToggle" class="btn-ghost btn-sm" type="button">☀️ Light</button>
          <button id="btnLogout" class="btn-ghost btn-sm" type="button">Sign out</button>
        </div>
      </div>
    </aside>

    <!-- Main Content -->
    <main class="main-area">
      <div class="topbar">
        <div class="row">
          <span class="status-pill"><span id="cloudDot" class="status-dot"></span><span id="cloudStatusText">Cloud Brain</span></span>
          <span id="signalPill" class="chip">Checking pulse…</span>
        </div>
        <div class="topbar-actions">
          <button id="btnInstallPwa" class="btn-sm btn-matcha" style="display:none;">⬇ Install App</button>
          <button id="btnRefreshActive" class="btn-sm">↻ Refresh</button>
          <button id="btnTopCmd" class="btn-sm btn-peri">⌘K</button>
        </div>
      </div>

      <!-- 1. LOUNGE (Command Center) -->
      <section id="ws-overview" class="workspace-pane active">
        <div class="hero-banner">
          <img class="bg-art" src="/api/dashboard?asset=lounge-banner" alt="Studio" onerror="this.style.display='none'" />
          ${PORCELAIN_FLOURISH_SVG}
          <div class="hero-overlay"></div>
          <div class="hero-content">
            <div>
              <div id="heroGreeting" class="hero-greeting">Good morning, Operator</div>
              <div id="heroSub" class="hero-sub">Warm cup, clear desk, calm focus.</div>
            </div>
            <div class="row">
              <button class="btn-peach btn-sm" data-act="silence_60">🤫 Silence 1h</button>
              <button class="btn-butter btn-sm" data-act="voice_preview">🎙️ Test Voice</button>
              <button class="btn-sm" data-act="ooda_dry_run">🧭 Dry-Run OODA</button>
            </div>
          </div>
        </div>

        <div class="grid-4" id="overviewKpis">
          <div class="card"><div class="kpi-label">Today Focus</div><div id="kpiTodayFocus" class="kpi-num">—</div><div class="kpi-label" id="kpiTodayTrades">0 trades</div></div>
          <div class="card"><div class="kpi-label">7-Day Focus</div><div id="kpiWeekFocus" class="kpi-num">—</div><div class="kpi-label" id="kpiWeekFacts">0 facts</div></div>
          <div class="card"><div class="kpi-label">Energy Delta</div><div id="kpiEnergy" class="kpi-num">—</div><div class="kpi-label">moving average</div></div>
          <div class="card"><div class="kpi-label">Voice Briefings</div><div id="kpiVoice" class="kpi-num" style="font-size:20px;">ON</div><button id="btnToggleVoiceQuick" class="btn-sm" style="margin-top:6px;">Toggle</button></div>
        </div>

        <div class="grid-2">
          <div class="card">
            <div class="card-title"><h3>⚡ 1-Line Quick Logger</h3><span class="chip peach">4F Trade</span></div>
            <form id="quickLogForm" class="row">
              <input id="quickLogInput" type="text" placeholder="e.g. B1 F1 J15 or Shipped auth flow" style="flex:1; min-width:180px;" />
              <button type="submit" class="btn-matcha">Log</button>
            </form>
            <div id="voicePlayerWrap" style="margin-top:12px; display:none;">
              <div class="row" style="justify-content:space-between; margin-bottom:4px;">
                <span class="chip butter" id="voiceProviderBadge">deepgram-aura-1</span>
              </div>
              <audio id="voicePreviewAudio" controls style="width:100%; height:34px;"></audio>
            </div>
          </div>

          <div class="card">
            <div class="card-title"><h3>🌙 Quick Controls</h3><span class="chip peri" id="nightModeBadge">pending</span></div>
            <div class="row">
              <button class="btn-sm btn-matcha" data-ns="approve">✅ Approve Night Shift</button>
              <button class="btn-sm" data-ns="swap">🔄 Swap Quest</button>
              <button class="btn-sm" data-ns="rest">🌙 Rest Tonight</button>
              <button class="btn-sm" data-act="silence_30">Silence 30m</button>
              <button class="btn-sm" data-act="silence_120">Silence 2h</button>
            </div>
          </div>
        </div>

        <div class="grid-2">
          <div class="card">
            <div class="card-title"><h3>🕒 Unified Activity Stream</h3><span class="chip">Live</span></div>
            <div id="activityStream" class="stack" style="gap:8px;">Loading stream…</div>
          </div>
          <div class="card">
            <div class="card-title"><h3>🎵 FabricPipe &amp; Schedule</h3><span id="ambientMoodChip" class="chip peri">—</span></div>
            <div id="overviewMusicCal" class="stack" style="gap:8px;">Loading…</div>
          </div>
        </div>
      </section>

      <!-- 2. DIGITAL TWIN -->
      <section id="ws-twin" class="workspace-pane">
        <div class="card between">
          <div class="row" style="gap:12px;">
            <img class="section-thumb" src="/api/dashboard?asset=nightshift-moon" alt="Night Shift" onerror="this.style.display='none'" />
            <div>
              <h2>Digital Twin Control Deck</h2>
              <div style="color:var(--muted); font-size:13px;">Autonomous overnight quests, approvals, quotas &amp; brain files.</div>
            </div>
          </div>
          <div class="row">
            <span id="twinNightModeBadge" class="chip peri">pending</span>
            <button class="btn-sm btn-matcha" data-ns="approve">✅ Approve</button>
            <button class="btn-sm" data-ns="swap">🔄 Swap</button>
            <button class="btn-sm" data-ns="rest">🌙 Rest</button>
            <button class="btn-sm" data-act="ooda_dry_run">🧭 Dry-Run OODA</button>
            <button id="btnTwinToggleVoice" class="btn-sm">🎙️ Voice</button>
            <button class="btn-sm btn-butter" data-act="twin_trigger_night_shift_dry">Preview Night Shift</button>
            <button class="btn-sm btn-peri" data-act="twin_trigger_morning_dry">Preview Morning Report</button>
            <button class="btn-sm btn-matcha" data-act="dream_run">✨ Run Dream</button>
          </div>
        </div>

        <div id="twinReportReader" class="report-reader" style="position:relative;">
          ${PORCELAIN_FLOURISH_SVG}
          <div class="between" style="position:relative; z-index:1;">
            <div class="row" style="gap:8px;">
              <span class="hanko-seal">報</span>
              <div>
                <h3 class="display-font" style="font-size:20px;">Morning &amp; Overnight Report Reader</h3>
                <div style="font-size:12px; color:var(--muted);" id="twinReportMeta">Full un-truncated Digital Twin debrief &amp; actions</div>
              </div>
            </div>
            <div class="row">
              <button id="btnTwinLoadMorning" class="btn-sm btn-peri">☀️ Load Morning Report</button>
              <button id="btnTwinLoadNight" class="btn-sm btn-butter">🌙 Load Night Shift</button>
              <button id="btnTwinSpeakReport" class="btn-sm" data-act="voice_preview">🎙️ Listen</button>
            </div>
          </div>
          <div id="twinReportBody" class="report-reader-body">Tap <strong>Load Morning Report</strong> or <strong>Load Night Shift</strong> to read the full formatted report here.</div>
          <div class="row" style="margin-top:14px; border-top:1px solid var(--border); padding-top:12px;">
            <button class="btn-sm btn-matcha" data-rfb="useful">👍 Useful</button>
            <button class="btn-sm" data-rfb="deeper">🔍 Go Deeper</button>
            <button class="btn-sm" data-rfb="pivot">↪️ Pivot</button>
            <button class="btn-sm btn-peach" id="btnTwinRunTopQuest">▶ Run Step</button>
          </div>
        </div>

        <div class="grid-2">
          <div class="card">
            <div class="card-title"><h3>🚀 Autonomous Quest Board</h3><button id="btnNewQuest" class="btn-sm btn-peach">+ Quest</button></div>
            <div id="twinQuests" class="stack" style="gap:10px;">Loading quests…</div>
          </div>
          <div class="stack">
            <div class="card">
              <div class="card-title"><h3>📊 5-Provider Quota Radar</h3><span id="quotaSummaryChip" class="chip butter">—</span></div>
              <div id="twinQuotas" class="stack" style="gap:10px;">Loading quotas…</div>
            </div>
            <div class="card">
              <div class="card-title"><h3>🛡️ HITL Approval Queue</h3></div>
              <div id="twinApprovals" class="stack" style="gap:8px;">No pending approvals.</div>
            </div>
          </div>
        </div>

        <div class="grid-2">
          <div class="card">
            <div class="card-title"><h3>📁 Brain Files &amp; Editor</h3><span class="chip">Path-jailed</span></div>
            <div id="workspaceFilesList" class="row" style="margin-bottom:10px;"></div>
            <div id="workspaceEditorStatus" style="font-size:12px; color:var(--muted); margin-bottom:6px;">Select a file above to read or edit.</div>
            <textarea id="workspaceEditorArea" rows="10" style="width:100%;" placeholder="# Select /constitution.md, /sops/ooda.md, /memory/dream-latest.md..."></textarea>
            <div class="row" style="margin-top:8px; justify-content:flex-end;">
              <button id="btnSaveWorkspaceFile" class="btn-matcha btn-sm">💾 Save File</button>
            </div>
          </div>
          <div class="card">
            <div class="card-title"><h3>🧩 Hermes Skills &amp; Recent OODA</h3></div>
            <div id="twinSkills" class="row" style="margin-bottom:10px;"></div>
            <div id="twinLogs" class="stack" style="gap:6px; max-height:260px; overflow-y:auto;">Loading logs…</div>
          </div>
        </div>
      </section>

      <!-- 3. KNOWLEDGE VAULT -->
      <section id="ws-knowledge" class="workspace-pane">
        <div class="card between">
          <div class="row" style="gap:12px;">
            <img class="section-thumb" src="/api/dashboard?asset=vault-emblem" alt="Vault" onerror="this.style.display='none'" />
            <div>
              <h2>Knowledge Vault</h2>
              <div style="color:var(--muted); font-size:13px;">Search 3,840+ saved reels, concepts &amp; bi-temporal Cloud Graph edges.</div>
            </div>
          </div>
          <div class="row">
            <button id="btnKbModeCards" class="btn-sm btn-peri" aria-pressed="true">Reels &amp; Cards</button>
            <button id="btnKbModeGraph" class="btn-sm" aria-pressed="false">Bi-Temporal Graph</button>
          </div>
        </div>

        <div id="kbCardsPane" class="stack">
          <div class="card">
            <div class="row" style="margin-bottom:10px;">
              <input id="kbSearchInput" type="text" placeholder="Search reels, concepts, tags…" style="flex:1; min-width:200px;" />
              <button id="btnKbSearch" class="btn-peach btn-sm">Search</button>
              <span id="kbResultCount" class="chip">—</span>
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
          <div class="card-title"><h3>🕸️ Bi-Temporal Cloud Graph</h3><span class="chip peri">Active + Superseded</span></div>
          <div id="biTemporalNodes" class="stack" style="gap:8px;">Loading graph…</div>
        </div>
      </section>

      <!-- 4. MEMORY & JOURNEY -->
      <section id="ws-memory" class="workspace-pane">
        <div class="card between">
          <div>
            <h2>Memory &amp; Journey</h2>
            <div style="color:var(--muted); font-size:13px;">Working memory records across all 6 domains + Study Decks.</div>
          </div>
          <button id="btnNewMemory" class="btn-peach btn-sm">+ Memory Record</button>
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
          <div class="card-title"><h3>🎓 Study Decks</h3></div>
          <div id="studyDecksRow" class="row">Loading…</div>
        </div>
      </section>

      <!-- 5. OPS & LOGS -->
      <section id="ws-ops" class="workspace-pane">
        <div class="grid-2">
          <div class="card">
            <div class="card-title"><h3>⏰ QStash Crons &amp; Schedules</h3><button id="btnNewCron" class="btn-sm btn-peach">+ Cron</button></div>
            <div id="opsCronsList" class="stack" style="gap:8px;">Loading crons…</div>
          </div>
          <div class="stack">
            <div class="card">
              <div class="card-title"><h3>📸 Instagram Saved Reels Sync</h3></div>
              <div id="opsIgCard" class="stack" style="gap:8px;">Loading…</div>
            </div>
            <div class="card">
              <div class="card-title"><h3>📡 Sensor Freshness</h3></div>
              <div id="opsSensorsList" class="stack" style="gap:6px;">Loading…</div>
            </div>
          </div>
        </div>
        <div class="grid-2">
          <div class="card">
            <div class="card-title"><h3>🎵 FabricPipe / Sonic Mind</h3></div>
            <div id="opsSonicList" class="stack" style="gap:6px;">Loading…</div>
          </div>
          <div class="card">
            <div class="card-title"><h3>📅 Calendar Blocks</h3></div>
            <div id="opsCalendarList" class="stack" style="gap:6px;">Loading…</div>
          </div>
        </div>
      </section>

      <!-- 6. SETTINGS & ACCESS -->
      <section id="ws-settings" class="workspace-pane">
        <div class="grid-2">
          <div class="card">
            <div class="card-title"><h3>🔐 Session &amp; Access</h3></div>
            <div id="settingsAuthInfo" class="stack" style="gap:8px;">Loading…</div>
          </div>
          <div class="card">
            <div class="card-title"><h3>🩺 System Health Matrix</h3></div>
            <div id="settingsHealthInfo" class="stack" style="gap:8px;">Loading…</div>
          </div>
        </div>
        <div class="card">
          <div class="card-title"><h3>📲 Install App (PWA)</h3><span class="chip peri">Offline Shell + Share Sheet</span></div>
          <p style="margin:0 0 10px; font-size:13px; color:var(--muted);">
            Install Fabric HQ to your home screen or desktop for instant full-screen access and Android Share Sheet capture directly into Knowledge Vault.
          </p>
          <div class="row">
            <button id="btnInstallPwaSettings" class="btn-sm btn-matcha" style="display:none;">⬇ Install Fabric HQ</button>
            <span id="pwaInstallHint" class="chip">iOS Safari: Share → Add to Home Screen</span>
          </div>
        </div>
      </section>
    </main>
  </div>

  <!-- Mobile Bottom Tab Bar -->
  <nav class="mobile-nav" id="mobileNav">
    <button class="active" data-ws="overview"><span>🛋️</span><span>Lounge</span></button>
    <button data-ws="twin"><span>🌙</span><span>Twin</span></button>
    <button data-ws="knowledge"><span>📚</span><span>Vault</span></button>
    <button data-ws="memory"><span>🧠</span><span>Memory</span></button>
    <button data-ws="ops"><span>⏱️</span><span>Ops</span></button>
    <button data-ws="settings"><span>⚙️</span><span>Setup</span></button>
  </nav>

  <!-- Generic Drawer / Modal -->
  <div id="genericModal" class="modal-backdrop">
    <div class="modal-card">
      <div class="between" style="margin-bottom:12px;">
        <h3 id="modalTitle" class="display-font" style="font-size:18px;">Details</h3>
        <button id="btnCloseModal" class="btn-ghost btn-sm">✕</button>
      </div>
      <div id="modalBody"></div>
    </div>
  </div>

  <!-- Cmd+K Command Palette -->
  <div id="cmdPalette" class="modal-backdrop">
    <div class="modal-card" style="max-width:520px;">
      <input id="cmdInput" type="text" placeholder="Jump to workspace or run action…" style="width:100%; margin-bottom:10px;" />
      <div id="cmdList" class="stack" style="gap:6px;"></div>
    </div>
  </div>

  <script>${CONSOLE_CLIENT_JS}</script>
</body>
</html>`;
}
