export function renderMissionControlHtml(): string {
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, viewport-fit=cover" />
  <title>Fabric OS — Mission Control</title>
  <meta name="description" content="Fabric OS Dual-Brain Mission Control SPA & Telegram Mini App" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Space+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <style>
    :root {
      --bg: #120E0B;
      --surface: #1C1611;
      --surface-2: #241C16;
      --border: #2A211A;
      --accent: #D98A3C;
      --accent-soft: rgba(217, 138, 60, 0.14);
      --text: #E6DDD2;
      --muted: #9E9082;
      --ok: #5FA876;
      --ok-soft: rgba(95, 168, 118, 0.15);
      --warn: #D9A441;
      --danger: #D16056;
      --danger-soft: rgba(209, 96, 86, 0.15);
      --shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
      --radius: 16px;
      --radius-sm: 10px;
    }

    html[data-theme="light"] {
      --bg: #F7F3EB;
      --surface: #FFFDF9;
      --surface-2: #F1EBE0;
      --border: #E2D9C9;
      --accent: #B86A20;
      --accent-soft: rgba(184, 106, 32, 0.12);
      --text: #2C221A;
      --muted: #6F6155;
      --ok: #2E7D4A;
      --ok-soft: rgba(46, 125, 74, 0.12);
      --warn: #A87314;
      --danger: #B83D32;
      --danger-soft: rgba(184, 61, 50, 0.12);
      --shadow: 0 8px 24px rgba(44, 34, 26, 0.08);
    }

    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: var(--bg);
      color: var(--text);
      font-family: "Space Grotesk", -apple-system, BlinkMacSystemFont, sans-serif;
      -webkit-font-smoothing: antialiased;
      overflow-x: hidden;
    }
    .mono { font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, monospace; }

    .app {
      max-width: 1220px;
      margin: 0 auto;
      padding: 16px 14px 48px;
    }
    .is-telegram .app {
      padding-top: 8px;
      padding-bottom: 36px;
    }

    /* Header */
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 4px 16px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 16px;
      flex-wrap: wrap;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .brand-mark {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      background: var(--accent-soft);
      border: 1px solid var(--accent);
      display: grid;
      place-items: center;
      color: var(--accent);
      font-weight: 700;
      font-size: 16px;
      flex-shrink: 0;
    }
    .brand-title {
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.02em;
      line-height: 1.1;
    }
    .brand-sub {
      font-size: 11px;
      color: var(--muted);
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    /* Buttons & Badges */
    button, .btn {
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      padding: 7px 11px;
      border-radius: var(--radius-sm);
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease, transform 0.1s ease;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      text-decoration: none;
    }
    button:hover, .btn:hover { border-color: var(--accent); }
    button:active { transform: translateY(1px); }
    button:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn-accent {
      background: var(--accent);
      border-color: var(--accent);
      color: #16100B;
    }
    html[data-theme="light"] .btn-accent { color: #FFFDF9; }
    .btn-ok {
      background: var(--ok-soft);
      border-color: var(--ok);
      color: var(--ok);
    }
    .btn-danger {
      background: var(--danger-soft);
      border-color: var(--danger);
      color: var(--danger);
    }

    .badge {
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      padding: 2px 7px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--muted);
      white-space: nowrap;
    }
    .badge-ok { color: var(--ok); border-color: var(--ok); background: var(--ok-soft); }
    .badge-accent { color: var(--accent); border-color: var(--accent); background: var(--accent-soft); }
    .badge-danger { color: var(--danger); border-color: var(--danger); background: var(--danger-soft); }

    /* Bento Grid */
    .grid {
      display: grid;
      grid-template-columns: repeat(12, minmax(0, 1fr));
      gap: 14px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 16px;
      box-shadow: var(--shadow);
      min-width: 0;
    }
    .span-12 { grid-column: span 12; }
    .span-8 { grid-column: span 8; }
    .span-7 { grid-column: span 7; }
    .span-6 { grid-column: span 6; }
    .span-5 { grid-column: span 5; }
    .span-4 { grid-column: span 4; }

    @media (max-width: 920px) {
      .span-8, .span-7, .span-6, .span-5, .span-4 { grid-column: span 12; }
    }

    .card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 12px;
      flex-wrap: wrap;
    }
    .card-title {
      font-size: 14px;
      font-weight: 700;
      letter-spacing: -0.01em;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .card-meta { font-size: 11px; color: var(--muted); }

    /* Hero KPI Strip */
    .kpi-row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: 10px;
      margin-bottom: 14px;
    }
    .kpi {
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 10px 12px;
    }
    .kpi-label { font-size: 10px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
    .kpi-val { font-size: 19px; font-weight: 700; margin-top: 3px; }
    .kpi-sub { font-size: 10px; color: var(--muted); margin-top: 2px; }

    /* Quota Bars */
    .quota-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 10px;
    }
    .quota-item {
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 10px 12px;
    }
    .quota-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 12px;
      font-weight: 600;
      margin-bottom: 6px;
    }
    .bar-track {
      position: relative;
      height: 8px;
      border-radius: 999px;
      background: var(--bg);
      border: 1px solid var(--border);
      overflow: hidden;
    }
    .bar-fill {
      height: 100%;
      border-radius: 999px;
      background: var(--accent);
      transition: width 0.35s ease;
    }
    .bar-target {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 80%;
      width: 2px;
      background: var(--text);
      opacity: 0.45;
    }
    .quota-foot {
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      color: var(--muted);
      margin-top: 6px;
    }

    /* Lists */
    .list { display: flex; flex-direction: column; gap: 10px; }
    .item {
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 12px;
    }
    .item-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .item-title { font-size: 13px; font-weight: 600; }
    .item-body { font-size: 12px; color: var(--muted); margin-top: 5px; line-height: 1.45; }
    .item-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }

    /* Chips */
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      font-size: 11px;
      padding: 4px 9px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface-2);
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }

    /* Drawer / Modal */
    .drawer {
      display: none;
      margin-top: 12px;
      padding: 12px;
      background: var(--bg);
      border: 1px dashed var(--accent);
      border-radius: var(--radius-sm);
    }
    .drawer.open { display: block; }
    .field-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 8px;
      margin-bottom: 8px;
    }
    input, select, textarea {
      width: 100%;
      font-family: inherit;
      font-size: 12px;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
    }
    textarea { min-height: 64px; resize: vertical; }

    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(8, 6, 4, 0.72);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
      z-index: 60;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      width: 100%;
      max-width: 760px;
      max-height: 86vh;
      overflow-y: auto;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 18px;
      box-shadow: var(--shadow);
    }
    pre.artifact-pre {
      white-space: pre-wrap;
      word-break: break-word;
      font-family: "JetBrains Mono", monospace;
      font-size: 11.5px;
      line-height: 1.55;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px;
      margin: 10px 0 0;
      color: var(--text);
    }

    .toast {
      position: fixed;
      bottom: 18px;
      right: 18px;
      background: var(--surface);
      border: 1px solid var(--accent);
      color: var(--text);
      padding: 10px 14px;
      border-radius: 10px;
      font-size: 12px;
      box-shadow: var(--shadow);
      z-index: 80;
      display: none;
      max-width: 320px;
    }
    .toast.show { display: block; }
    .empty { font-size: 12px; color: var(--muted); padding: 8px 2px; }
  </style>
</head>
<body>
  <div class="app" id="appRoot">
    <header class="topbar">
      <div class="brand">
        <div class="brand-mark">F</div>
        <div>
          <div class="brand-title">Fabric OS Mission Control</div>
          <div class="brand-sub mono" id="syncStatus">Initializing dual-brain telemetry…</div>
        </div>
      </div>
      <div class="actions">
        <button id="btnTheme" title="Toggle warm dark / mellow cream theme">◐ Theme</button>
        <button id="btnAuth" title="Configure operator secret for mutations">🔑 Auth</button>
        <button id="btnDryOoda">⚡ Dry-Run OODA</button>
        <button id="btnRefresh" class="btn-accent">↻ Refresh</button>
      </div>
    </header>

    <main class="grid">
      <!-- 1. Cortex & Quota Burn Bar -->
      <section class="card span-12" id="panelCortex">
        <div class="card-head">
          <div class="card-title">
            Cortex & Daily Quota Burn
            <span class="badge" id="cloudHealthBadge">Checking…</span>
          </div>
          <div class="card-meta mono" id="cortexMeta">80/20 autonomous headroom policy</div>
        </div>
        <div class="kpi-row" id="kpiRow">
          <div class="kpi"><div class="kpi-label">Quota Burn</div><div class="kpi-val mono" id="kpiBurn">—%</div><div class="kpi-sub">Target 80%</div></div>
          <div class="kpi"><div class="kpi-label">Quest Runs Today</div><div class="kpi-val mono" id="kpiRuns">—</div><div class="kpi-sub" id="kpiQuestsTotal">— queued/active</div></div>
          <div class="kpi"><div class="kpi-label">Pending Approvals</div><div class="kpi-val mono" id="kpiApprovals">—</div><div class="kpi-sub">HITL gate</div></div>
          <div class="kpi"><div class="kpi-label">Human Silence</div><div class="kpi-val mono" id="kpiSilence">—</div><div class="kpi-sub" id="kpiLastOoda">OODA idle</div></div>
          <div class="kpi"><div class="kpi-label">Active Crons</div><div class="kpi-val mono" id="kpiCrons">—</div><div class="kpi-sub">Upstash QStash</div></div>
        </div>
        <div class="quota-grid" id="quotaGrid">
          <div class="empty">Loading provider quotas…</div>
        </div>
      </section>

      <!-- 2. Autonomous Digital Twin Quest Board -->
      <section class="card span-7" id="panelQuests">
        <div class="card-head">
          <div class="card-title">Autonomous Digital Twin Quest Board</div>
          <div class="actions">
            <button id="btnToggleNewQuest">+ New Quest</button>
            <button id="btnRunNextQuest" class="btn-accent">▶ Run Next</button>
          </div>
        </div>

        <div class="drawer" id="newQuestDrawer">
          <div class="field-grid">
            <input id="nqTitle" placeholder="Quest title (e.g. BDBN Graph Neural Nets Drill)" />
            <input id="nqSlug" placeholder="slug (auto if blank)" />
            <select id="nqKind">
              <option value="deep_research">deep_research</option>
              <option value="study_prep">study_prep</option>
              <option value="repo_audit">repo_audit</option>
              <option value="micro_app">micro_app</option>
              <option value="experiment">experiment</option>
            </select>
            <input id="nqPriority" type="number" min="1" max="10" value="7" placeholder="Priority 1-10" />
          </div>
          <textarea id="nqGoal" placeholder="Concrete deliverable goal for the overnight Digital Twin…"></textarea>
          <div class="item-actions">
            <button id="btnCreateQuest" class="btn-ok">Save Quest</button>
            <button id="btnCancelQuest">Cancel</button>
          </div>
        </div>

        <div class="list" id="questList">
          <div class="empty">Loading autonomous quests…</div>
        </div>
      </section>

      <!-- 3. HITL Approval Queue -->
      <section class="card span-5" id="panelApprovals">
        <div class="card-head">
          <div class="card-title">HITL Approval Queue</div>
          <span class="card-meta mono" id="approvalsMeta">Pending actions</span>
        </div>
        <div class="list" id="approvalList">
          <div class="empty">No pending approvals.</div>
        </div>
      </section>

      <!-- 4. Knowledge Graph & Hermes Skills -->
      <section class="card span-6" id="panelGraphSkills">
        <div class="card-head">
          <div class="card-title">Knowledge Graph & Hermes Skills</div>
          <span class="card-meta mono" id="graphMeta">PropertyGraph · /skills/*.md</span>
        </div>
        <div class="card-meta" style="margin-bottom:6px;font-weight:600;color:var(--text);">Active Threads</div>
        <div class="chips" id="graphChips" style="margin-bottom:14px;">
          <div class="empty">Loading graph nodes…</div>
        </div>
        <div class="card-meta" style="margin-bottom:6px;font-weight:600;color:var(--text);">Procedural Skills</div>
        <div class="list" id="skillsList">
          <div class="empty">Loading skills…</div>
        </div>
      </section>

      <!-- 5. Gateway & Schedules -->
      <section class="card span-6" id="panelGateway">
        <div class="card-head">
          <div class="card-title">Gateway & Schedules</div>
          <span class="card-meta mono" id="gatewayMeta">Vercel · Firestore · QStash</span>
        </div>
        <div class="card-meta" style="margin-bottom:6px;font-weight:600;color:var(--text);">Upstash QStash Crons</div>
        <div class="list" id="cronList" style="margin-bottom:14px;">
          <div class="empty">Loading schedules…</div>
        </div>
        <div class="card-meta" style="margin-bottom:6px;font-weight:600;color:var(--text);">Working Memory Slices</div>
        <div class="chips" id="memoryChips">
          <div class="empty">Loading memory…</div>
        </div>
      </section>

      <!-- 6. Sonic Mind / FabricPipe -->
      <section class="card span-12" id="panelSonicMind">
        <div class="card-head">
          <div class="card-title">
            Sonic Mind & FabricPipe
            <span class="badge badge-ok" id="sonicSyncBadge">Sync Ready</span>
          </div>
          <span class="card-meta mono" id="sonicMeta">/api/music/sync · Sensor Bus: fabric_pipe</span>
        </div>
        <div class="kpi-row" style="margin-bottom:12px;">
          <div class="kpi"><div class="kpi-label">Indexed Songs</div><div class="kpi-val mono" id="kpiSongs">—</div><div class="kpi-sub">Personal memory vault</div></div>
          <div class="kpi"><div class="kpi-label">Playlists</div><div class="kpi-val mono" id="kpiPlaylists">—</div><div class="kpi-sub">Smart mixes & collections</div></div>
          <div class="kpi"><div class="kpi-label">Ambient Mood</div><div class="kpi-val mono" id="kpiMood" style="font-size:15px;">—</div><div class="kpi-sub">Cloud Brain signal</div></div>
          <div class="kpi"><div class="kpi-label">Last Sync</div><div class="kpi-val mono" id="kpiSonicSync" style="font-size:14px;">—</div><div class="kpi-sub">Bi-directional NewPipe</div></div>
        </div>
        <div class="grid" style="gap:10px;">
          <div class="span-7">
            <div class="card-meta" style="margin-bottom:6px;font-weight:600;color:var(--text);">Recent Listening Stream</div>
            <div class="list" id="sonicTracksList">
              <div class="empty">No playback telemetry synced yet.</div>
            </div>
          </div>
          <div class="span-5">
            <div class="card-meta" style="margin-bottom:6px;font-weight:600;color:var(--text);">Top Playlists</div>
            <div class="list" id="sonicPlaylistsList">
              <div class="empty">No playlists synced yet.</div>
            </div>
          </div>
        </div>
      </section>
    </main>
  </div>

  <!-- Artifact Viewer Modal -->
  <div class="modal-backdrop" id="artifactModal">
    <div class="modal">
      <div class="card-head">
        <div class="card-title mono" id="artifactTitle">Quest Artifact</div>
        <button id="btnCloseArtifact">✕ Close</button>
      </div>
      <pre class="artifact-pre" id="artifactBody">Loading…</pre>
    </div>
  </div>

  <!-- Operator Auth Modal -->
  <div class="modal-backdrop" id="authModal">
    <div class="modal" style="max-width:440px;">
      <div class="card-head">
        <div class="card-title">Operator Authentication</div>
        <button id="btnCloseAuth">✕ Close</button>
      </div>
      <div class="item-body" style="margin-bottom:10px;">
        Enter your <span class="mono">FABRIC_API_SECRET</span> to unlock live Cloud Brain mutations (Approve/Reject, Run Quest, Create Quest). Stored only in this browser session.
      </div>
      <input id="authSecretInput" type="password" placeholder="Bearer secret…" />
      <div class="item-actions">
        <button id="btnSaveAuth" class="btn-accent">Save Secret</button>
        <button id="btnClearAuth" class="btn-danger">Clear</button>
      </div>
    </div>
  </div>

  <div class="toast" id="toast"></div>

  <script>
    (function () {
      const SECRET_KEY = "fabric_operator_secret";
      const THEME_KEY = "fabric_mission_theme";

      function getSecret() {
        try {
          return sessionStorage.getItem(SECRET_KEY) || localStorage.getItem(SECRET_KEY) || "";
        } catch {
          return "";
        }
      }

      function setSecret(val) {
        try {
          if (val) {
            sessionStorage.setItem(SECRET_KEY, val);
            localStorage.setItem(SECRET_KEY, val);
          } else {
            sessionStorage.removeItem(SECRET_KEY);
            localStorage.removeItem(SECRET_KEY);
          }
        } catch {}
      }

      function escapeHtml(str) {
        return String(str == null ? "" : str)
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
          .replace(/'/g, "&#39;");
      }

      function showToast(msg, isError) {
        const el = document.getElementById("toast");
        if (!el) return;
        el.textContent = msg;
        el.style.borderColor = isError ? "var(--danger)" : "var(--accent)";
        el.classList.add("show");
        clearTimeout(showToast._t);
        showToast._t = setTimeout(() => el.classList.remove("show"), 3200);
      }

      // Theme initialization
      const savedTheme = (() => {
        try { return localStorage.getItem(THEME_KEY) || "dark"; } catch { return "dark"; }
      })();
      document.documentElement.setAttribute("data-theme", savedTheme);

      // Telegram Mini App integration
      try {
        if (window.Telegram && window.Telegram.WebApp) {
          const tg = window.Telegram.WebApp;
          tg.ready();
          tg.expand();
          if (tg.initData && tg.initData.length > 0) {
            document.documentElement.classList.add("is-telegram");
          }
        }
      } catch {}

      async function apiAction(action, payload) {
        const secret = getSecret();
        if (!secret) {
          document.getElementById("authModal").classList.add("open");
          showToast("Enter FABRIC_API_SECRET to perform actions", true);
          return null;
        }
        const resp = await fetch("/api/dashboard?action=" + encodeURIComponent(action), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + secret,
          },
          body: JSON.stringify(payload || {}),
        });
        const data = await resp.json().catch(() => ({ ok: false, error: "Invalid JSON" }));
        if (!resp.ok || data.ok === false) {
          showToast(data.error || ("Action failed (" + resp.status + ")"), true);
          return null;
        }
        return data;
      }

      function renderQuotas(snapshot) {
        const grid = document.getElementById("quotaGrid");
        const q = snapshot.cloud && snapshot.cloud.quotas;
        const providers = q && Array.isArray(q.providers) ? q.providers : [];
        if (!providers.length) {
          grid.innerHTML = '<div class="empty">Cloud Brain quotas unavailable (check connectivity).</div>';
          return;
        }
        grid.innerHTML = providers.map((p) => {
          const pct = Math.min(100, Number(p.utilizationPct || 0));
          const badge = p.inCooldown
            ? '<span class="badge badge-danger">cooldown</span>'
            : p.configured
              ? '<span class="badge badge-ok">live</span>'
              : '<span class="badge">off</span>';
          return (
            '<div class="quota-item">' +
              '<div class="quota-top"><span>' + escapeHtml(p.label || p.providerId) + '</span>' + badge + '</div>' +
              '<div class="bar-track">' +
                '<div class="bar-fill" style="width:' + pct + '%;background:' + (p.inCooldown ? 'var(--danger)' : 'var(--accent)') + '"></div>' +
                '<div class="bar-target" title="80% autonomous cap"></div>' +
              '</div>' +
              '<div class="quota-foot mono">' +
                '<span>' + escapeHtml(p.requestsUsed) + '/' + escapeHtml(p.dailyRequestLimit) + ' req</span>' +
                '<span>' + pct + '% burn</span>' +
              '</div>' +
            '</div>'
          );
        }).join("");
      }

      function renderQuests(snapshot) {
        const list = document.getElementById("questList");
        const qObj = snapshot.cloud && snapshot.cloud.quests;
        const quests = qObj && Array.isArray(qObj.quests) ? qObj.quests : [];
        if (!quests.length) {
          list.innerHTML = '<div class="empty">No autonomous quests loaded.</div>';
          return;
        }
        list.innerHTML = quests.map((q) => {
          const statusClass =
            q.status === "active" ? "badge-ok" :
            q.status === "paused" ? "badge-danger" :
            "badge-accent";
          const scoreTxt = q.last_critique_score ? " · Score " + q.last_critique_score + "/10" : "";
          return (
            '<div class="item">' +
              '<div class="item-head">' +
                '<div class="item-title">' + escapeHtml(q.title) + '</div>' +
                '<div class="chips">' +
                  '<span class="badge">' + escapeHtml(q.kind) + '</span>' +
                  '<span class="badge ' + statusClass + '">' + escapeHtml(q.status) + '</span>' +
                  '<span class="badge mono">P' + escapeHtml(q.priority) + '</span>' +
                '</div>' +
              '</div>' +
              '<div class="item-body">' + escapeHtml(q.last_summary || q.goal) + '</div>' +
              '<div class="card-meta mono" style="margin-top:6px;">Runs: ' + escapeHtml(q.runs_count || 0) + scoreTxt + '</div>' +
              '<div class="item-actions">' +
                '<button data-run-quest="' + escapeHtml(q.id) + '" class="btn-accent">▶ Run Step</button>' +
                '<button data-artifact-slug="' + escapeHtml(q.slug) + '">📄 View Artifact</button>' +
                '<button data-toggle-slug="' + escapeHtml(q.slug) + '" data-next-status="' + (q.status === "paused" ? "active" : "paused") + '">' +
                  (q.status === "paused" ? "▶ Resume" : "⏸ Pause") +
                '</button>' +
              '</div>' +
            '</div>'
          );
        }).join("");
      }

      function renderApprovals(snapshot) {
        const list = document.getElementById("approvalList");
        const aObj = snapshot.cloud && snapshot.cloud.approvals;
        const approvals = (aObj && Array.isArray(aObj.approvals) ? aObj.approvals : [])
          .filter((a) => a.status === "pending");
        document.getElementById("approvalsMeta").textContent = approvals.length + " pending";
        if (!approvals.length) {
          list.innerHTML = '<div class="empty">Queue is clear — no pending HITL approvals.</div>';
          return;
        }
        list.innerHTML = approvals.map((a) => (
          '<div class="item">' +
            '<div class="item-head">' +
              '<div class="item-title">' + escapeHtml(a.title) + '</div>' +
              '<span class="badge badge-accent">' + escapeHtml(a.action_type) + '</span>' +
            '</div>' +
            '<div class="item-body">' + escapeHtml(a.summary) + '</div>' +
            '<div class="item-actions">' +
              '<button data-approve-id="' + escapeHtml(a.id) + '" class="btn-ok">✓ Approve</button>' +
              '<button data-reject-id="' + escapeHtml(a.id) + '" class="btn-danger">✕ Reject</button>' +
            '</div>' +
          '</div>'
        )).join("");
      }

      function renderGraphAndSkills(snapshot) {
        const gChips = document.getElementById("graphChips");
        const nodes = (snapshot.cloud && snapshot.cloud.graphNodes) || [];
        if (!nodes.length) {
          gChips.innerHTML = '<div class="empty">No graph nodes returned.</div>';
        } else {
          gChips.innerHTML = nodes.slice(0, 18).map((n) => (
            '<span class="chip mono">' + escapeHtml(n.title || n.id) + '</span>'
          )).join("");
        }

        const sList = document.getElementById("skillsList");
        const sObj = snapshot.cloud && snapshot.cloud.skills;
        const skills = sObj && Array.isArray(sObj.skills) ? sObj.skills : [];
        if (!skills.length) {
          sList.innerHTML = '<div class="empty">No Hermes skills loaded.</div>';
        } else {
          sList.innerHTML = skills.slice(0, 6).map((s) => (
            '<div class="item">' +
              '<div class="item-head">' +
                '<div class="item-title">' + escapeHtml(s.title || s.slug) + '</div>' +
                '<span class="badge ' + (s.status === "proven" ? "badge-ok" : "badge-accent") + '">' + escapeHtml(s.status || "experiment") + '</span>' +
              '</div>' +
              '<div class="card-meta mono" style="margin-top:4px;">/' + escapeHtml(s.slug) + ' · uses: ' + escapeHtml(s.uses ?? 0) + '</div>' +
            '</div>'
          )).join("");
        }
      }

      function renderGateway(snapshot) {
        const cList = document.getElementById("cronList");
        const crons = (snapshot.gateway && snapshot.gateway.crons) || [];
        document.getElementById("kpiCrons").textContent = String(crons.filter((c) => c.enabled).length);
        if (!crons.length) {
          cList.innerHTML = '<div class="empty">No Upstash QStash crons found.</div>';
        } else {
          cList.innerHTML = crons.slice(0, 8).map((c) => (
            '<div class="item">' +
              '<div class="item-head">' +
                '<div class="item-title">' + escapeHtml(c.title) + '</div>' +
                '<span class="badge ' + (c.enabled ? "badge-ok" : "") + '">' + (c.enabled ? "enabled" : "paused") + '</span>' +
              '</div>' +
              '<div class="card-meta mono" style="margin-top:4px;">' + escapeHtml(c.key) + ' · ' + escapeHtml(c.scheduleType) + '</div>' +
            '</div>'
          )).join("");
        }

        const mChips = document.getElementById("memoryChips");
        const mem = (snapshot.gateway && snapshot.gateway.memory) || [];
        if (!mem.length) {
          mChips.innerHTML = '<div class="empty">No working memory slices loaded.</div>';
        } else {
          mChips.innerHTML = mem.slice(0, 12).map((m) => (
            '<span class="chip mono">' + escapeHtml(m.domain) + '/' + escapeHtml(m.key) + '</span>'
          )).join("");
        }
      }

      function renderSonicMind(snapshot) {
        const sonic = (snapshot.gateway && snapshot.gateway.sonicMind) || {};
        document.getElementById("kpiSongs").textContent = String(sonic.songsCount ?? 0);
        document.getElementById("kpiPlaylists").textContent = String(sonic.playlistsCount ?? 0);
        document.getElementById("kpiMood").textContent = sonic.ambientMood ? String(sonic.ambientMood) : "neutral";
        document.getElementById("kpiSonicSync").textContent = sonic.lastSyncedAt
          ? new Date(sonic.lastSyncedAt).toLocaleDateString()
          : "Standby";

        const tList = document.getElementById("sonicTracksList");
        const tracks = Array.isArray(sonic.recentTracks) ? sonic.recentTracks : [];
        if (!tracks.length) {
          tList.innerHTML = '<div class="empty">No playback telemetry synced yet.</div>';
        } else {
          tList.innerHTML = tracks.map((t) => (
            '<div class="item">' +
              '<div class="item-head">' +
                '<div class="item-title">' + escapeHtml(t.title || t.videoId) + '</div>' +
                '<span class="badge mono">' + escapeHtml(t.artist || "track") + '</span>' +
              '</div>' +
            '</div>'
          )).join("");
        }

        const pList = document.getElementById("sonicPlaylistsList");
        const playlists = Array.isArray(sonic.topPlaylists) ? sonic.topPlaylists : [];
        if (!playlists.length) {
          pList.innerHTML = '<div class="empty">No playlists synced yet.</div>';
        } else {
          pList.innerHTML = playlists.map((p) => (
            '<div class="item">' +
              '<div class="item-head">' +
                '<div class="item-title">' + escapeHtml(p.name) + '</div>' +
                '<span class="badge ' + (p.isSmartMix ? "badge-accent" : "") + '">' + escapeHtml(p.count) + ' tracks</span>' +
              '</div>' +
            '</div>'
          )).join("");
        }
      }

      function renderSnapshot(snapshot) {
        const h = snapshot.cloud && snapshot.cloud.health;
        const badge = document.getElementById("cloudHealthBadge");
        if (snapshot.cloud && snapshot.cloud.reachable) {
          badge.textContent = "Cloud Brain Live";
          badge.className = "badge badge-ok";
        } else if (snapshot.cloud && snapshot.cloud.configured) {
          badge.textContent = "Cloud Brain Degraded";
          badge.className = "badge badge-danger";
        } else {
          badge.textContent = "Cloud Unconfigured";
          badge.className = "badge";
        }

        const q = snapshot.cloud && snapshot.cloud.quotas;
        const burn = h && typeof h.quotaBurnPct === "number"
          ? h.quotaBurnPct
          : q && typeof q.aggregateBurnPct === "number"
            ? q.aggregateBurnPct
            : null;
        document.getElementById("kpiBurn").textContent = burn === null ? "—%" : burn + "%";
        document.getElementById("kpiRuns").textContent = h && h.questRunsToday != null ? String(h.questRunsToday) : "—";
        document.getElementById("kpiQuestsTotal").textContent = (h && h.questsCount != null ? h.questsCount : "—") + " tracked";
        document.getElementById("kpiApprovals").textContent = h && h.pendingApprovals != null ? String(h.pendingApprovals) : "—";
        const sil = h && typeof h.hoursSinceHumanSignal === "number" ? h.hoursSinceHumanSignal.toFixed(1) + "h" : "—";
        document.getElementById("kpiSilence").textContent = sil;
        document.getElementById("kpiLastOoda").textContent = h && h.lastOodaAction ? "OODA: " + h.lastOodaAction : "OODA idle";

        document.getElementById("syncStatus").textContent =
          "Updated " + new Date(snapshot.generatedAt || Date.now()).toLocaleTimeString() +
          (snapshot.cloud && snapshot.cloud.errors && snapshot.cloud.errors.length
            ? " · " + snapshot.cloud.errors.length + " upstream warning(s)"
            : "");

        renderQuotas(snapshot);
        renderQuests(snapshot);
        renderApprovals(snapshot);
        renderGraphAndSkills(snapshot);
        renderGateway(snapshot);
        renderSonicMind(snapshot);
      }

      async function loadCockpit() {
        try {
          const resp = await fetch("/api/dashboard?format=json", { cache: "no-store" });
          const data = await resp.json();
          renderSnapshot(data);
        } catch (err) {
          document.getElementById("syncStatus").textContent = "Failed to fetch cockpit telemetry";
          showToast("Telemetry fetch failed", true);
        }
      }

      // Wire events
      document.getElementById("btnTheme").addEventListener("click", () => {
        const cur = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
        document.documentElement.setAttribute("data-theme", cur);
        try { localStorage.setItem(THEME_KEY, cur); } catch {}
      });

      document.getElementById("btnRefresh").addEventListener("click", loadCockpit);

      document.getElementById("btnAuth").addEventListener("click", () => {
        document.getElementById("authSecretInput").value = getSecret();
        document.getElementById("authModal").classList.add("open");
      });
      document.getElementById("btnCloseAuth").addEventListener("click", () => {
        document.getElementById("authModal").classList.remove("open");
      });
      document.getElementById("btnSaveAuth").addEventListener("click", () => {
        setSecret(document.getElementById("authSecretInput").value.trim());
        document.getElementById("authModal").classList.remove("open");
        showToast("Operator secret saved in browser session");
      });
      document.getElementById("btnClearAuth").addEventListener("click", () => {
        setSecret("");
        document.getElementById("authSecretInput").value = "";
        showToast("Operator secret cleared");
      });

      document.getElementById("btnCloseArtifact").addEventListener("click", () => {
        document.getElementById("artifactModal").classList.remove("open");
      });

      document.getElementById("btnToggleNewQuest").addEventListener("click", () => {
        document.getElementById("newQuestDrawer").classList.toggle("open");
      });
      document.getElementById("btnCancelQuest").addEventListener("click", () => {
        document.getElementById("newQuestDrawer").classList.remove("open");
      });
      document.getElementById("btnCreateQuest").addEventListener("click", async () => {
        const title = document.getElementById("nqTitle").value.trim();
        const rawSlug = document.getElementById("nqSlug").value.trim();
        const slug = rawSlug || title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        const kind = document.getElementById("nqKind").value;
        const priority = Number(document.getElementById("nqPriority").value || "7");
        const goal = document.getElementById("nqGoal").value.trim();
        if (!title || !goal) {
          showToast("Title and goal are required", true);
          return;
        }
        const res = await apiAction("quest_create", { slug, title, kind, priority, goal, status: "queued" });
        if (res) {
          showToast("Quest queued: " + slug);
          document.getElementById("newQuestDrawer").classList.remove("open");
          document.getElementById("nqTitle").value = "";
          document.getElementById("nqSlug").value = "";
          document.getElementById("nqGoal").value = "";
          await loadCockpit();
        }
      });

      document.getElementById("btnRunNextQuest").addEventListener("click", async () => {
        showToast("Running next autonomous quest step…");
        const res = await apiAction("quest_run", { dryRun: false, force: true });
        if (res) {
          showToast(res.skipped ? (res.reason || "Skipped") : "Quest step completed");
          await loadCockpit();
        }
      });

      document.getElementById("btnDryOoda").addEventListener("click", async () => {
        const res = await apiAction("ooda_dry_run", {});
        if (res && res.decision) {
          showToast("OODA dry-run: " + res.decision.action + " — " + res.decision.reason);
        }
      });

      document.body.addEventListener("click", async (ev) => {
        const btn = ev.target.closest("button");
        if (!btn) return;
        const runQuestId = btn.getAttribute("data-run-quest");
        if (runQuestId) {
          showToast("Executing quest step…");
          const res = await apiAction("quest_run", { questId: runQuestId, dryRun: false, force: true });
          if (res) {
            showToast(res.skipped ? (res.reason || "Skipped") : "Artifact updated");
            await loadCockpit();
          }
          return;
        }
        const slug = btn.getAttribute("data-artifact-slug");
        if (slug) {
          document.getElementById("artifactTitle").textContent = "/quests/" + slug + ".md";
          document.getElementById("artifactBody").textContent = "Loading artifact…";
          document.getElementById("artifactModal").classList.add("open");
          const res = await apiAction("quest_artifact", { slug });
          document.getElementById("artifactBody").textContent =
            res && res.content ? res.content : "No artifact generated yet for this quest.";
          return;
        }
        const toggleSlug = btn.getAttribute("data-toggle-slug");
        if (toggleSlug) {
          const nextStatus = btn.getAttribute("data-next-status");
          const res = await apiAction("quest_status", { slug: toggleSlug, status: nextStatus });
          if (res) {
            showToast("Quest " + toggleSlug + " -> " + nextStatus);
            await loadCockpit();
          }
          return;
        }
        const approveId = btn.getAttribute("data-approve-id");
        if (approveId) {
          const res = await apiAction("approve", { id: approveId });
          if (res) {
            showToast("Approved " + approveId);
            await loadCockpit();
          }
          return;
        }
        const rejectId = btn.getAttribute("data-reject-id");
        if (rejectId) {
          const res = await apiAction("reject", { id: rejectId });
          if (res) {
            showToast("Rejected " + rejectId);
            await loadCockpit();
          }
        }
      });

      loadCockpit();
    })();
  </script>
</body>
</html>`;
}
