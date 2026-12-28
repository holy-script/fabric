/**
 * Fabric HQ — "Porcelain & Celadon" / "Midnight Lacquer" Design System Styles
 *
 * Dual themes inspired by East Asian Qinghua (blue-and-white) & Kyo-yaki porcelain:
 * - Dark Default: "Midnight Lacquer" (#11151E / #181F2E / #212A3D)
 * - Light Toggle: "Porcelain & Celadon" (#EAE7DF / #F2EFE8 / #E2DDD3)
 * Typography: Instrument Serif · Plus Jakarta Sans · Fira Code
 */

export const SUNDAY_STUDIO_CSS = `
  :root {
    --bg: #11151E;
    --surface: #181F2E;
    --surface-2: #212A3D;
    --border: #2E3A54;
    --peach: #FF8B7B;
    --matcha: #6ED4A8;
    --peri: #8FB8FF;
    --butter: #F2CF7E;
    --danger: #FF8591;
    --text: #EDEAE2;
    --muted: #A9B4C9;
    --seal: #D9534F;
    --glaze-line: rgba(143, 184, 255, 0.2);
    --shadow: 0 12px 32px rgba(6, 8, 14, 0.48);
    --shadow-sm: 0 4px 12px rgba(6, 8, 14, 0.28);
    --spring: cubic-bezier(0.34, 1.56, 0.64, 1);
    --radius: 18px;
    --radius-sm: 12px;
    --sidebar-w: 240px;
    --font-display: 'Instrument Serif', 'Bricolage Grotesque', Georgia, serif;
    --font-body: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
    --font-mono: 'Fira Code', ui-monospace, monospace;
  }

  [data-theme="light"] {
    --bg: #EAE7DF;
    --surface: #F2EFE8;
    --surface-2: #E2DDD3;
    --border: rgba(31, 78, 140, 0.2);
    --peach: #A6342A;
    --matcha: #23664E;
    --peri: #1F4E8C;
    --butter: #7E5410;
    --danger: #9E2632;
    --text: #18202E;
    --muted: #445063;
    --seal: #A6342A;
    --glaze-line: rgba(31, 78, 140, 0.16);
    --shadow: 0 6px 20px rgba(24, 32, 46, 0.08);
    --shadow-sm: 0 2px 6px rgba(24, 32, 46, 0.06);
  }

  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0;
    background: var(--bg);
    color: var(--text);
    font-family: var(--font-body);
    font-size: 14px;
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
    transition: background 0.25s ease, color 0.25s ease;
  }

  h1, h2, h3, .display-font {
    font-family: var(--font-display);
    margin: 0;
    letter-spacing: -0.02em;
  }
  code, pre, .mono { font-family: var(--font-mono); }

  /* ── Animations ── */
  @keyframes breathe {
    0%, 100% { transform: scale(1) translateY(0); box-shadow: 0 0 0 0 rgba(155, 177, 255, 0.28); }
    50% { transform: scale(1.04) translateY(-2px); box-shadow: 0 0 0 10px rgba(155, 177, 255, 0); }
  }
  @keyframes floatIn {
    from { opacity: 0; transform: translateY(10px) scale(0.99); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes popToast {
    from { opacity: 0; transform: translateY(14px) scale(0.94); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }

  /* ── Buttons & Inputs (Tactile Game-Feel) ── */
  button, .btn {
    font-family: var(--font-body);
    font-weight: 600;
    font-size: 13px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface-2);
    color: var(--text);
    padding: 8px 14px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    transition: transform 0.2s var(--spring), background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
  }
  button:hover, .btn:hover { transform: translateY(-1px); border-color: var(--peri); }
  button:active, .btn:active { transform: scale(0.96); }
  button:disabled { opacity: 0.55; cursor: not-allowed; transform: none; }
  .btn-peach { background: var(--peach); color: #11151E; border-color: transparent; }
  .btn-matcha { background: var(--matcha); color: #11151E; border-color: transparent; }
  .btn-peri { background: var(--peri); color: #11151E; border-color: transparent; }
  .btn-butter { background: var(--butter); color: #11151E; border-color: transparent; }
  .btn-danger { background: rgba(255, 133, 145, 0.16); color: var(--danger); border-color: rgba(255, 133, 145, 0.35); }
  [data-theme="light"] .btn-peach { color: #F7F4EC; }
  [data-theme="light"] .btn-matcha { color: #F7F4EC; }
  [data-theme="light"] .btn-peri { color: #F7F4EC; }
  [data-theme="light"] .btn-butter { color: #F7F4EC; }
  [data-theme="light"] .btn-danger { background: rgba(158, 38, 50, 0.10); color: var(--danger); border-color: rgba(158, 38, 50, 0.35); }
  .btn-ghost { background: transparent; border-color: transparent; color: var(--muted); }
  .btn-ghost:hover { background: var(--surface-2); color: var(--text); border-color: transparent; }
  .btn-sm { padding: 5px 10px; font-size: 12px; border-radius: 10px; }

  input, select, textarea {
    font-family: var(--font-body);
    font-size: 13px;
    background: var(--bg);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 9px 12px;
    outline: none;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  input:focus, select:focus, textarea:focus {
    border-color: var(--peri);
    box-shadow: 0 0 0 3px rgba(155, 177, 255, 0.18);
  }
  textarea { font-family: var(--font-mono); font-size: 12.5px; line-height: 1.55; resize: vertical; }

  /* ── Layout Shell ── */
  .app-shell {
    display: flex;
    min-height: 100vh;
  }

  .sidebar {
    width: var(--sidebar-w);
    background: var(--surface);
    border-right: 1px solid var(--border);
    padding: 18px 14px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    position: sticky;
    top: 0;
    height: 100vh;
    flex-shrink: 0;
  }
  .brand-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 6px;
  }
  .companion-orb {
    width: 38px; height: 38px;
    border-radius: 50%;
    overflow: hidden;
    border: 2px solid var(--peri);
    flex-shrink: 0;
    animation: breathe 4.2s ease-in-out infinite;
    background: var(--surface-2);
  }
  .companion-orb img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .brand-title { font-family: var(--font-display); font-weight: 700; font-size: 17px; line-height: 1.1; }
  .brand-sub { font-size: 11px; color: var(--muted); }

  .nav-list { display: flex; flex-direction: column; gap: 4px; flex: 1; }
  .nav-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 12px;
    color: var(--muted);
    background: transparent;
    border: 1px solid transparent;
    justify-content: flex-start;
    font-weight: 600;
    font-size: 13.5px;
    width: 100%;
  }
  .nav-item:hover { background: var(--surface-2); color: var(--text); border-color: transparent; }
  .nav-item.active {
    background: var(--surface-2);
    color: var(--text);
    border-color: var(--border);
    box-shadow: var(--shadow-sm);
  }
  .nav-item.active .nav-dot { background: var(--peach); }
  .nav-icon { font-size: 16px; width: 20px; text-align: center; }

  .sidebar-footer {
    border-top: 1px solid var(--border);
    padding-top: 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .main-area {
    flex: 1;
    min-width: 0;
    padding: 20px 24px 88px;
    max-width: 1280px;
    margin: 0 auto;
    width: 100%;
  }

  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 18px;
    flex-wrap: wrap;
  }
  .topbar-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 11px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    background: var(--surface);
    border: 1px solid var(--border);
  }
  .status-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
  .status-dot.ok { background: var(--matcha); box-shadow: 0 0 8px var(--matcha); }
  .status-dot.warn { background: var(--butter); }
  .status-dot.err { background: var(--danger); }

  /* ── Cards & Grids ── */
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 18px;
    box-shadow: var(--shadow);
    animation: floatIn 0.28s ease both;
  }
  .card-soft {
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 12px 14px;
  }
  .card-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 12px;
  }
  .card-title h3 { font-size: 15px; font-weight: 700; }

  .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
  .grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
  .grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
  .stack { display: flex; flex-direction: column; gap: 14px; }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .between { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }

  /* ── Lounge Hero Banner ── */
  .hero-banner {
    position: relative;
    border-radius: 22px;
    overflow: hidden;
    border: 1px solid var(--border);
    min-height: 168px;
    display: flex;
    align-items: flex-end;
    padding: 20px 22px;
    box-shadow: var(--shadow);
    background: linear-gradient(135deg, #181F2E 0%, #11151E 60%, #1D263B 100%);
  }
  .hero-banner img.bg-art {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.48;
    pointer-events: none;
  }
  [data-theme="light"] .hero-banner img.bg-art { opacity: 0.34; }
  [data-theme="light"] .hero-banner { background: linear-gradient(135deg, #F2EFE8 0%, #EAE7DF 60%, #DCE4EF 100%); }
  .hero-overlay {
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, rgba(17,21,30,0.14) 0%, rgba(17,21,30,0.84) 100%);
    pointer-events: none;
  }
  [data-theme="light"] .hero-overlay {
    background: linear-gradient(180deg, rgba(234,231,223,0.18) 0%, rgba(234,231,223,0.92) 100%);
  }
  .porcelain-flourish {
    position: absolute;
    top: 10px;
    right: 12px;
    width: 84px;
    height: 44px;
    opacity: 0.45;
    pointer-events: none;
    color: var(--peri);
    z-index: 1;
  }
  .hanko-seal {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 5px;
    border: 1.5px solid var(--seal);
    color: var(--seal);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 13px;
    line-height: 1;
    flex-shrink: 0;
    background: rgba(166, 52, 42, 0.08);
    letter-spacing: 0;
  }
  .report-reader {
    border: 1px solid var(--glaze-line);
    border-radius: var(--radius);
    background: var(--surface);
    padding: 20px 22px;
    box-shadow: var(--shadow);
  }
  .report-reader-body {
    line-height: 1.7;
    font-size: 14px;
    color: var(--text);
    white-space: pre-wrap;
    word-break: break-word;
    margin-top: 12px;
  }
  .report-reader-body h1, .report-reader-body h2, .report-reader-body h3 {
    margin: 14px 0 6px;
    font-family: var(--font-display);
  }
  .report-reader-body b, .report-reader-body strong { color: var(--peri); }
  .report-reader-body a { color: var(--peri); text-decoration: underline; }
  .hero-content {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    width: 100%;
    gap: 16px;
    flex-wrap: wrap;
  }
  .hero-greeting { font-family: var(--font-display); font-size: 26px; font-weight: 700; line-height: 1.15; }
  .hero-sub { color: var(--muted); font-size: 13.5px; margin-top: 4px; }

  .kpi-num { font-family: var(--font-display); font-size: 26px; font-weight: 700; line-height: 1.1; }
  .kpi-label { font-size: 12px; color: var(--muted); font-weight: 600; }

  .chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 11.5px;
    font-weight: 600;
    background: var(--surface-2);
    border: 1px solid var(--border);
    color: var(--muted);
  }
  .chip.peach { color: var(--peach); border-color: rgba(255,139,123,0.4); }
  .chip.matcha { color: var(--matcha); border-color: rgba(110,212,168,0.4); }
  .chip.peri { color: var(--peri); border-color: rgba(143,184,255,0.4); }
  .chip.butter { color: var(--butter); border-color: rgba(242,207,126,0.4); }
  .chip.active { background: var(--peri); color: #11151E; border-color: transparent; cursor: pointer; }
  [data-theme="light"] .chip.peach { border-color: rgba(166,52,42,0.3); }
  [data-theme="light"] .chip.matcha { border-color: rgba(35,102,78,0.3); }
  [data-theme="light"] .chip.peri { border-color: rgba(31,78,140,0.3); }
  [data-theme="light"] .chip.butter { border-color: rgba(126,84,16,0.3); }
  [data-theme="light"] .chip.active { background: var(--peri); color: #F7F4EC; border-color: transparent; }

  .meter {
    height: 8px;
    border-radius: 999px;
    background: var(--bg);
    overflow: hidden;
    border: 1px solid var(--border);
  }
  .meter > span { display: block; height: 100%; border-radius: 999px; background: var(--peri); transition: width 0.35s ease; }

  .list-item {
    padding: 11px 13px;
    border-radius: 12px;
    background: var(--surface-2);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .kb-card {
    padding: 14px;
    border-radius: 14px;
    background: var(--surface-2);
    border: 1px solid var(--border);
    cursor: pointer;
    transition: transform 0.2s var(--spring), border-color 0.15s ease;
  }
  .kb-card:hover { transform: translateY(-2px); border-color: var(--peach); }

  .section-thumb {
    width: 52px; height: 52px;
    border-radius: 14px;
    object-fit: cover;
    border: 1px solid var(--border);
    flex-shrink: 0;
  }

  .workspace-pane { display: none; }
  .workspace-pane.active { display: flex; flex-direction: column; gap: 16px; }

  /* ── Modals & Cmd+K ── */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(10, 11, 18, 0.72);
    backdrop-filter: blur(6px);
    z-index: 60;
    display: none;
    align-items: center;
    justify-content: center;
    padding: 18px;
  }
  .modal-backdrop.open { display: flex; }
  .modal-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 20px;
    padding: 20px;
    max-width: 720px;
    width: 100%;
    max-height: 86vh;
    overflow-y: auto;
    box-shadow: var(--shadow);
    animation: floatIn 0.2s var(--spring);
  }
  .toast {
    position: fixed;
    bottom: 22px;
    right: 22px;
    z-index: 80;
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--peri);
    border-radius: 14px;
    padding: 10px 16px;
    font-size: 13px;
    font-weight: 600;
    box-shadow: var(--shadow);
    animation: popToast 0.22s var(--spring);
    max-width: 360px;
  }

  /* ── Mobile Bottom Tab Bar ── */
  .mobile-nav {
    display: none;
    position: fixed;
    bottom: 0; left: 0; right: 0;
    background: var(--surface);
    border-top: 1px solid var(--border);
    padding: 6px 6px calc(6px + env(safe-area-inset-bottom));
    z-index: 40;
    justify-content: space-around;
  }
  .mobile-nav button {
    flex-direction: column;
    gap: 2px;
    font-size: 10.5px;
    padding: 6px 8px;
    border: none;
    background: transparent;
    color: var(--muted);
  }
  .mobile-nav button.active { color: var(--peach); }

  /* ── Sign-In Lounge ── */
  .signin-wrap {
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: radial-gradient(circle at 20% 20%, rgba(143,184,255,0.12), transparent 45%),
                radial-gradient(circle at 80% 80%, rgba(255,139,123,0.10), transparent 45%),
                var(--bg);
  }
  .signin-card {
    max-width: 440px;
    width: 100%;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 26px;
    padding: 28px;
    box-shadow: var(--shadow);
    text-align: center;
    animation: floatIn 0.35s var(--spring);
  }
  .signin-art {
    width: 96px; height: 96px;
    border-radius: 50%;
    margin: 0 auto 14px;
    overflow: hidden;
    border: 3px solid var(--peri);
    animation: breathe 4.2s ease-in-out infinite;
    background: var(--surface-2);
  }
  .signin-art img { width: 100%; height: 100%; object-fit: cover; }

  @media (max-width: 920px) {
    .grid-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .grid-3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 760px) {
    .sidebar { display: none; }
    .mobile-nav { display: flex; }
    .main-area { padding: 14px 14px 86px; }
    .grid-2, .grid-3, .grid-4 { grid-template-columns: 1fr; }
    .toast { bottom: 76px; right: 14px; left: 14px; max-width: none; }
  }
`;
