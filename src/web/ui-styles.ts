/**
 * Fabric HQ — East Asian Porcelain & Celadon / Midnight Lacquer Design System
 *
 * Authentic Qinghua (blue-and-white) ceramic museum aesthetic:
 * - Light Default: "Porcelain & Celadon" (#EBE7DF / #F3F0E8 / #E2DDD2)
 * - Dark Toggle:   "Midnight Lacquer"    (#0E131D / #151C2B / #1D263A)
 * Typography: Instrument Serif · Space Grotesk · Fira Code
 */

export const SUNDAY_STUDIO_CSS = `
  :root {
    --bg: #0E131D;
    --surface: #151C2B;
    --surface-2: #1D263A;
    --border: #2C3852;
    --border-strong: rgba(139, 184, 255, 0.34);
    --peach: #FF8575;
    --matcha: #6DD4A6;
    --peri: #8BB8FF;
    --butter: #F0CD7A;
    --danger: #FF8591;
    --text: #EFECE4;
    --muted: #A6B2C8;
    --seal: #D9534F;
    --glaze-line: rgba(139, 184, 255, 0.22);
    --shadow: 0 10px 28px rgba(4, 7, 14, 0.45);
    --shadow-sm: 0 2px 10px rgba(4, 7, 14, 0.32);
    --ease: cubic-bezier(0.22, 1, 0.36, 1);
    --radius: 8px;
    --radius-sm: 6px;
    --sidebar-w: 264px;
    --font-display: 'Instrument Serif', Georgia, 'Times New Roman', serif;
    --font-body: 'Space Grotesk', system-ui, -apple-system, sans-serif;
    --font-mono: 'Fira Code', ui-monospace, SFMono-Regular, monospace;
  }

  [data-theme="light"] {
    --bg: #EBE7DF;
    --surface: #F3F0E8;
    --surface-2: #E2DDD2;
    --border: rgba(27, 70, 124, 0.22);
    --border-strong: rgba(27, 70, 124, 0.42);
    --peach: #A33127;
    --matcha: #21634B;
    --peri: #1B467C;
    --butter: #7E5512;
    --danger: #9B2330;
    --text: #161E2C;
    --muted: #435066;
    --seal: #A33127;
    --glaze-line: rgba(27, 70, 124, 0.16);
    --shadow: 0 4px 18px rgba(22, 30, 44, 0.06), 0 1px 3px rgba(22, 30, 44, 0.04);
    --shadow-sm: 0 1px 4px rgba(22, 30, 44, 0.05);
  }

  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0;
    background-color: var(--bg);
    background-image:
      radial-gradient(ellipse at 12% 8%, rgba(27, 70, 124, 0.055), transparent 46%),
      radial-gradient(ellipse at 88% 92%, rgba(163, 49, 39, 0.035), transparent 42%);
    background-attachment: fixed;
    color: var(--text);
    font-family: var(--font-body);
    font-size: 14px;
    line-height: 1.55;
    -webkit-font-smoothing: antialiased;
    transition: background-color 0.25s ease, color 0.25s ease;
  }

  h1, h2, h3, .display-font {
    font-family: var(--font-display);
    font-weight: 400;
    margin: 0;
    letter-spacing: -0.01em;
    color: var(--text);
  }
  code, pre, .mono { font-family: var(--font-mono); }

  .kicker {
    font-family: var(--font-mono);
    font-size: 10.5px;
    font-weight: 500;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--peri);
    line-height: 1.2;
  }

  /* ── Animations ── */
  @keyframes fadeSlide {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: translateY(0); }
  }
  @keyframes popToast {
    from { opacity: 0; transform: translateY(12px) scale(0.96); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes slowPulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.6; }
  }

  /* ── Tactile Ceramic Buttons & Inputs ── */
  button, .btn {
    font-family: var(--font-body);
    font-weight: 500;
    font-size: 12.5px;
    letter-spacing: 0.01em;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    padding: 9px 16px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    text-decoration: none;
    transition: transform 0.16s var(--ease), background 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
    white-space: nowrap;
  }
  button svg, .btn svg { width: 15px; height: 15px; flex-shrink: 0; }
  button:hover:not(.btn-peach):not(.btn-matcha):not(.btn-peri):not(.btn-butter):not(.btn-danger):not(.btn-ghost):not(.chip),
  .btn:hover:not(.btn-peach):not(.btn-matcha):not(.btn-peri):not(.btn-butter):not(.btn-danger):not(.btn-ghost):not(.chip) {
    border-color: var(--peri);
    background: var(--surface-2);
    transform: translateY(-1px);
    box-shadow: var(--shadow-sm);
  }
  button:active, .btn:active { transform: translateY(0) scale(0.98); }
  button:disabled { opacity: 0.5; cursor: not-allowed; transform: none; }

  .btn-peach { background: var(--peach); color: #0E131D; border-color: transparent; }
  .btn-matcha { background: var(--matcha); color: #0E131D; border-color: transparent; }
  .btn-peri { background: var(--peri); color: #0E131D; border-color: transparent; }
  .btn-butter { background: var(--butter); color: #0E131D; border-color: transparent; }
  .btn-danger { background: rgba(255, 133, 145, 0.16); color: var(--danger); border-color: rgba(255, 133, 145, 0.35); }
  [data-theme="light"] .btn-peach { color: #F7F4EC; }
  [data-theme="light"] .btn-matcha { color: #F7F4EC; }
  [data-theme="light"] .btn-peri { color: #F7F4EC; }
  [data-theme="light"] .btn-butter { color: #F7F4EC; }
  [data-theme="light"] .btn-danger { background: rgba(155, 35, 48, 0.10); color: var(--danger); border-color: rgba(155, 35, 48, 0.35); }

  .btn-peach:hover { background: var(--peach); filter: brightness(1.08); border-color: transparent; transform: translateY(-1px); box-shadow: var(--shadow-sm); }
  .btn-matcha:hover { background: var(--matcha); filter: brightness(1.08); border-color: transparent; transform: translateY(-1px); box-shadow: var(--shadow-sm); }
  .btn-peri:hover { background: var(--peri); filter: brightness(1.08); border-color: transparent; transform: translateY(-1px); box-shadow: var(--shadow-sm); }
  .btn-butter:hover { background: var(--butter); filter: brightness(1.08); border-color: transparent; transform: translateY(-1px); box-shadow: var(--shadow-sm); }
  .btn-danger:hover { filter: brightness(0.96); transform: translateY(-1px); }
  .btn-ghost { background: transparent; border-color: transparent; color: var(--muted); }
  .btn-ghost:hover { background: var(--surface-2); color: var(--text); border-color: transparent; box-shadow: none; }
  .btn-sm { padding: 6px 12px; font-size: 12px; border-radius: 6px; }
  .btn-sm svg { width: 14px; height: 14px; }

  input, select, textarea {
    font-family: var(--font-body);
    font-size: 13.5px;
    background: var(--bg);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 10px 14px;
    outline: none;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  input:focus, select:focus, textarea:focus {
    border-color: var(--peri);
    box-shadow: 0 0 0 2px rgba(27, 70, 124, 0.18);
  }
  textarea { font-family: var(--font-mono); font-size: 12.5px; line-height: 1.6; resize: vertical; }

  /* ── Layout Shell ── */
  .app-shell {
    display: flex;
    min-height: 100vh;
  }

  .sidebar {
    width: var(--sidebar-w);
    background: var(--surface);
    border-right: 1px solid var(--border);
    padding: 28px 18px 22px;
    display: flex;
    flex-direction: column;
    gap: 20px;
    position: sticky;
    top: 0;
    height: 100vh;
    flex-shrink: 0;
  }
  .brand-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 6px 18px;
    border-bottom: 1px solid var(--border);
  }
  .companion-orb {
    width: 44px; height: 44px;
    border-radius: 50%;
    overflow: hidden;
    border: 1.5px solid var(--peri);
    padding: 2px;
    flex-shrink: 0;
    background: var(--surface);
    box-shadow: var(--shadow-sm);
  }
  .companion-orb img { width: 100%; height: 100%; object-fit: cover; border-radius: 50%; display: block; }
  .brand-title {
    font-family: var(--font-display);
    font-weight: 400;
    font-size: 24px;
    line-height: 1;
    display: flex;
    align-items: center;
    gap: 7px;
  }
  .brand-sub {
    font-family: var(--font-mono);
    font-size: 10px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--muted);
    margin-top: 4px;
  }

  .nav-list { display: flex; flex-direction: column; gap: 4px; flex: 1; }
  .nav-group-label {
    font-family: var(--font-mono);
    font-size: 10px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--muted);
    padding: 6px 12px 4px;
  }
  .nav-item {
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 10px 12px;
    border-radius: 6px;
    color: var(--muted);
    background: transparent;
    border: 1px solid transparent;
    border-left: 2.5px solid transparent;
    justify-content: flex-start;
    font-weight: 500;
    font-size: 13.5px;
    width: 100%;
    text-align: left;
  }
  .nav-item svg { width: 17px; height: 17px; stroke-width: 1.5; flex-shrink: 0; opacity: 0.85; }
  .nav-item:hover { background: var(--surface-2); color: var(--text); border-color: transparent; border-left-color: var(--glaze-line); transform: none; box-shadow: none; }
  .nav-item.active {
    background: var(--surface-2);
    color: var(--text);
    border-color: var(--border);
    border-left-color: var(--seal);
    font-weight: 600;
    box-shadow: var(--shadow-sm);
  }
  .nav-item.active svg { color: var(--peri); opacity: 1; }
  .nav-seal {
    margin-left: auto;
    font-family: var(--font-display);
    font-size: 12px;
    color: var(--muted);
    opacity: 0.65;
  }
  .nav-item.active .nav-seal { color: var(--seal); opacity: 1; }

  .sidebar-footer {
    border-top: 1px solid var(--border);
    padding-top: 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .main-area {
    flex: 1;
    min-width: 0;
    padding: 32px 44px 96px;
    max-width: 1380px;
    margin: 0 auto;
    width: 100%;
  }

  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    margin-bottom: 26px;
    padding-bottom: 16px;
    border-bottom: 1px solid var(--border);
    flex-wrap: wrap;
  }
  .topbar-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 5px 12px;
    border-radius: 6px;
    font-family: var(--font-mono);
    font-size: 11px;
    letter-spacing: 0.04em;
    font-weight: 500;
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text);
  }
  .status-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--muted); }
  .status-dot.ok { background: var(--matcha); box-shadow: 0 0 0 3px rgba(33, 99, 75, 0.2); }
  .status-dot.warn { background: var(--butter); }
  .status-dot.err { background: var(--danger); }

  /* ── Museum-Grade Porcelain Plaque Cards ── */
  .card {
    position: relative;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 24px 26px;
    box-shadow: var(--shadow);
    animation: fadeSlide 0.26s var(--ease) both;
  }
  .card-accent-top {
    border-top: 2px solid var(--peri);
  }
  .card-framed {
    box-shadow: var(--shadow), inset 0 0 0 4px var(--surface), inset 0 0 0 5px var(--glaze-line);
  }
  .card-soft {
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 13px 16px;
  }
  .card-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 16px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--glaze-line);
  }
  .card-title-left {
    display: flex;
    align-items: center;
    gap: 9px;
  }
  .card-title-left svg {
    width: 17px;
    height: 17px;
    color: var(--peri);
    flex-shrink: 0;
  }
  .card-title h3 {
    font-family: var(--font-display);
    font-size: 21px;
    font-weight: 400;
    line-height: 1.15;
  }

  .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
  .grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }
  .grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 18px; }
  .stack { display: flex; flex-direction: column; gap: 16px; }
  .row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .between { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; }

  /* ── Hanko Seal & Porcelain Ornaments ── */
  .hanko-seal {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 3px;
    border: 1.5px solid var(--seal);
    color: var(--seal);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 13px;
    line-height: 1;
    flex-shrink: 0;
    background: rgba(163, 49, 39, 0.08);
    letter-spacing: 0;
  }
  .hanko-seal-lg {
    width: 32px;
    height: 32px;
    font-size: 18px;
    border-width: 2px;
  }
  .corner-ornament {
    position: absolute;
    width: 22px;
    height: 22px;
    color: var(--peri);
    opacity: 0.45;
    pointer-events: none;
    z-index: 3;
  }
  .corner-ornament.tl { top: 8px; left: 8px; }
  .corner-ornament.tr { top: 8px; right: 8px; transform: scaleX(-1); }
  .corner-ornament.bl { bottom: 8px; left: 8px; transform: scaleY(-1); }
  .corner-ornament.br { bottom: 8px; right: 8px; transform: scale(-1, -1); }

  .porcelain-divider {
    display: flex;
    align-items: center;
    gap: 14px;
    color: var(--glaze-line);
    margin: 4px 0;
  }
  .porcelain-divider::before,
  .porcelain-divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--border);
  }
  .porcelain-divider svg { width: 42px; height: 14px; color: var(--peri); opacity: 0.5; flex-shrink: 0; }

  /* ── Lounge Hero Showcase Banner (Unobstructed Tiger/Pine Painting) ── */
  .hero-banner {
    position: relative;
    border-radius: 10px;
    overflow: hidden;
    border: 1px solid var(--border);
    box-shadow: var(--shadow), inset 0 0 0 4px rgba(243, 240, 232, 0.4), inset 0 0 0 5px var(--glaze-line);
    min-height: 270px;
    display: flex;
    align-items: center;
    padding: 34px 40px;
    background: var(--surface);
  }
  [data-theme="dark"] .hero-banner {
    box-shadow: var(--shadow), inset 0 0 0 4px rgba(21, 28, 43, 0.5), inset 0 0 0 5px var(--glaze-line);
  }
  .hero-banner img.bg-art {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: right 62%;
    opacity: 0.96;
    pointer-events: none;
  }
  [data-theme="dark"] .hero-banner img.bg-art {
    opacity: 0.72;
  }
  .hero-overlay {
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, var(--surface) 0%, var(--surface) 34%, rgba(243, 240, 232, 0.76) 49%, transparent 74%);
    pointer-events: none;
    z-index: 1;
  }
  [data-theme="dark"] .hero-overlay {
    background: linear-gradient(90deg, var(--surface) 0%, var(--surface) 36%, rgba(21, 28, 43, 0.78) 54%, rgba(21, 28, 43, 0.16) 80%);
  }
  .hero-content {
    position: relative;
    z-index: 2;
    max-width: 540px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .hero-greeting {
    font-family: var(--font-display);
    font-size: 46px;
    font-weight: 400;
    line-height: 1.04;
    letter-spacing: -0.02em;
    color: var(--text);
  }
  .hero-sub {
    color: var(--muted);
    font-size: 14.5px;
    line-height: 1.5;
    max-width: 440px;
  }

  /* ── Workspace Panoramic Art Banners (Twin, Vault, Memory) ── */
  .ws-art-banner {
    position: relative;
    border-radius: 10px;
    overflow: hidden;
    border: 1px solid var(--border);
    box-shadow: var(--shadow);
    min-height: 158px;
    display: flex;
    align-items: center;
    padding: 26px 34px;
    background: var(--surface);
  }
  .ws-art-banner img.ws-bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: right 62%;
    opacity: 0.96;
    pointer-events: none;
  }
  .ws-art-banner.koi { min-height: 186px; }
  .ws-art-banner.koi img.ws-bg { object-position: right 88%; }
  [data-theme="dark"] .ws-art-banner img.ws-bg {
    opacity: 0.68;
  }
  .ws-art-overlay {
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, var(--surface) 0%, var(--surface) 38%, rgba(243, 240, 232, 0.65) 56%, transparent 78%);
    pointer-events: none;
    z-index: 1;
  }
  [data-theme="dark"] .ws-art-overlay {
    background: linear-gradient(90deg, var(--surface) 0%, var(--surface) 40%, rgba(21, 28, 43, 0.72) 58%, rgba(21, 28, 43, 0.14) 84%);
  }
  /* Special midnight indigo treatment for Digital Twin Crane painting */
  .ws-art-banner.indigo {
    background: #0F1726;
    border-color: rgba(139, 184, 255, 0.28);
    min-height: 196px;
  }
  .ws-art-banner.indigo img.ws-bg { opacity: 0.96; object-position: right 42%; }
  .ws-art-banner.indigo .ws-art-overlay {
    background: linear-gradient(90deg, #0F1726 0%, #0F1726 38%, rgba(15, 23, 38, 0.72) 58%, transparent 82%);
  }
  .ws-art-banner.indigo h2,
  .ws-art-banner.indigo .ws-banner-sub { color: #EFECE4; }
  .ws-art-banner.indigo .ws-banner-sub { color: #B4C2D8; }
  .ws-art-banner.indigo .kicker { color: #9FC4FF; }
  .ws-art-banner.indigo .hanko-seal {
    border-color: #FF8575;
    color: #FF8575;
    background: rgba(255, 133, 117, 0.14);
  }
  .ws-art-content {
    position: relative;
    z-index: 2;
    max-width: 620px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .ws-art-content h2 {
    font-family: var(--font-display);
    font-size: 34px;
    line-height: 1.08;
    font-weight: 400;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .ws-banner-sub {
    font-size: 13.5px;
    color: var(--muted);
    max-width: 480px;
  }

  /* ── Editorial KPI Plaques ── */
  .kpi-card {
    position: relative;
    background: var(--surface);
    border: 1px solid var(--border);
    border-top: 2px solid var(--peri);
    border-radius: var(--radius);
    padding: 20px 22px;
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .kpi-num {
    font-family: var(--font-display);
    font-size: 36px;
    font-weight: 400;
    line-height: 1;
    color: var(--text);
    padding-bottom: 8px;
    border-bottom: 1px solid var(--glaze-line);
    margin: 2px 0;
  }
  .kpi-label {
    font-size: 12px;
    color: var(--muted);
    font-weight: 500;
  }

  /* ── Report Reader ── */
  .report-reader {
    position: relative;
    border: 1px solid var(--border);
    border-top: 2px solid var(--seal);
    border-radius: var(--radius);
    background: var(--surface);
    padding: 26px 30px;
    box-shadow: var(--shadow);
  }
  .report-reader-body {
    line-height: 1.78;
    font-size: 14.5px;
    color: var(--text);
    white-space: pre-wrap;
    word-break: break-word;
    margin-top: 16px;
    max-width: 82ch;
  }
  .report-reader-body h1, .report-reader-body h2, .report-reader-body h3 {
    margin: 18px 0 8px;
    font-family: var(--font-display);
    font-size: 24px;
  }
  .report-reader-body b, .report-reader-body strong { color: var(--peri); }
  .report-reader-body a { color: var(--peri); text-decoration: underline; }

  /* ── Chips & Meters ── */
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    border-radius: 4px;
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.02em;
    background: var(--surface-2);
    border: 1px solid var(--border);
    color: var(--muted);
  }
  .chip.peach { color: var(--peach); border-color: rgba(255,133,117,0.4); }
  .chip.matcha { color: var(--matcha); border-color: rgba(109,212,166,0.4); }
  .chip.peri { color: var(--peri); border-color: rgba(139,184,255,0.4); }
  .chip.butter { color: var(--butter); border-color: rgba(240,205,122,0.4); }
  .chip.active { background: var(--peri); color: #0E131D; border-color: transparent; cursor: pointer; }
  [data-theme="light"] .chip.peach { border-color: rgba(163,49,39,0.32); }
  [data-theme="light"] .chip.matcha { border-color: rgba(33,99,75,0.32); }
  [data-theme="light"] .chip.peri { border-color: rgba(27,70,124,0.32); }
  [data-theme="light"] .chip.butter { border-color: rgba(126,85,18,0.32); }
  [data-theme="light"] .chip.active { background: var(--peri); color: #F7F4EC; border-color: transparent; }

  .meter {
    height: 7px;
    border-radius: 3px;
    background: var(--bg);
    overflow: hidden;
    border: 1px solid var(--border);
  }
  .meter > span { display: block; height: 100%; border-radius: 2px; background: var(--peri); transition: width 0.35s ease; }

  .list-item {
    padding: 14px 16px;
    border-radius: var(--radius-sm);
    background: var(--bg);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 8px;
    transition: border-color 0.15s ease;
  }
  .list-item:hover { border-color: var(--border-strong); }
  .list-item .row { gap: 6px; }
  .list-item .btn-sm { padding: 5px 10px; font-size: 11.5px; }

  .kb-card {
    padding: 20px;
    border-radius: var(--radius);
    background: var(--surface);
    border: 1px solid var(--border);
    border-top: 2px solid var(--glaze-line);
    box-shadow: var(--shadow-sm);
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 8px;
    transition: transform 0.18s var(--ease), border-color 0.18s ease, box-shadow 0.18s ease;
  }
  .kb-card:hover {
    transform: translateY(-2px);
    border-color: var(--peri);
    border-top-color: var(--seal);
    box-shadow: var(--shadow);
  }
  .kb-card-title {
    font-family: var(--font-display);
    font-size: 21px;
    line-height: 1.2;
    color: var(--text);
  }

  .workspace-pane { display: none; }
  .workspace-pane.active { display: flex; flex-direction: column; gap: 24px; }

  /* ── Modals & Cmd+K ── */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(14, 19, 29, 0.65);
    backdrop-filter: blur(6px);
    z-index: 60;
    display: none;
    align-items: center;
    justify-content: center;
    padding: 20px;
  }
  .modal-backdrop.open { display: flex; }
  .modal-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-top: 2px solid var(--peri);
    border-radius: 10px;
    padding: 26px 28px;
    max-width: 720px;
    width: 100%;
    max-height: 86vh;
    overflow-y: auto;
    box-shadow: var(--shadow);
    animation: fadeSlide 0.2s var(--ease);
  }
  .toast {
    position: fixed;
    bottom: 24px;
    right: 24px;
    z-index: 80;
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--peri);
    border-left: 3px solid var(--seal);
    border-radius: 6px;
    padding: 11px 18px;
    font-size: 13px;
    font-weight: 500;
    box-shadow: var(--shadow);
    animation: popToast 0.22s var(--ease);
    max-width: 380px;
  }

  /* ── Mobile Bottom Tab Bar ── */
  .mobile-nav {
    display: none;
    position: fixed;
    bottom: 0; left: 0; right: 0;
    background: var(--surface);
    border-top: 1px solid var(--border);
    padding: 7px 6px calc(7px + env(safe-area-inset-bottom));
    z-index: 40;
    justify-content: space-around;
  }
  .mobile-nav button {
    flex-direction: column;
    gap: 3px;
    font-size: 10.5px;
    padding: 6px 8px;
    border: none;
    background: transparent;
    color: var(--muted);
    box-shadow: none;
  }
  .mobile-nav button svg { width: 18px; height: 18px; }
  .mobile-nav button.active { color: var(--seal); font-weight: 600; }

  /* ── Framed Porcelain Gallery Sign-In Lounge ── */
  .signin-wrap {
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 28px;
    background-color: var(--bg);
    background-image:
      radial-gradient(ellipse at 20% 20%, rgba(27, 70, 124, 0.09), transparent 50%),
      radial-gradient(ellipse at 82% 80%, rgba(163, 49, 39, 0.06), transparent 46%);
  }
  .signin-card {
    position: relative;
    max-width: 468px;
    width: 100%;
    background: var(--surface);
    border: 1px solid var(--border);
    border-top: 3px solid var(--peri);
    border-radius: 10px;
    padding: 40px 38px 32px;
    box-shadow: var(--shadow), inset 0 0 0 6px var(--surface), inset 0 0 0 7px var(--glaze-line);
    text-align: center;
    animation: fadeSlide 0.32s var(--ease);
  }
  .signin-art {
    width: 112px; height: 112px;
    border-radius: 50%;
    margin: 0 auto 20px;
    overflow: hidden;
    border: 2px solid var(--peri);
    padding: 4px;
    background: var(--surface);
    box-shadow: var(--shadow);
  }
  .signin-art img { width: 100%; height: 100%; object-fit: cover; border-radius: 50%; display: block; }

  /* ── Responsive ── */
  @media (max-width: 1060px) {
    .main-area { padding: 24px 28px 92px; }
    .grid-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .grid-3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 780px) {
    .sidebar { display: none; }
    .mobile-nav { display: flex; }
    .main-area { padding: 16px 16px 92px; }
    .grid-2, .grid-3, .grid-4 { grid-template-columns: 1fr; }
    .hero-banner { min-height: 230px; padding: 24px 22px; }
    .hero-banner img.bg-art { object-position: right bottom; opacity: 0.48; }
    .hero-overlay {
      background: linear-gradient(180deg, rgba(243, 240, 232, 0.84) 0%, rgba(243, 240, 232, 0.9) 55%, var(--surface) 100%);
    }
    [data-theme="dark"] .hero-overlay {
      background: linear-gradient(180deg, rgba(21, 28, 43, 0.76) 0%, rgba(21, 28, 43, 0.86) 55%, var(--surface) 100%);
    }
    .hero-greeting { font-size: 36px; }
    .ws-art-banner { min-height: 140px; padding: 22px 22px; }
    .ws-art-overlay {
      background: linear-gradient(180deg, rgba(243, 240, 232, 0.35) 0%, var(--surface) 76%);
    }
    [data-theme="dark"] .ws-art-overlay {
      background: linear-gradient(180deg, rgba(21, 28, 43, 0.4) 0%, var(--surface) 76%);
    }
    .ws-art-banner.indigo .ws-art-overlay {
      background: linear-gradient(180deg, rgba(15, 23, 38, 0.4) 0%, #0F1726 78%);
    }
    .ws-art-content h2 { font-size: 28px; }
    .card { padding: 18px 20px; }
    .toast { bottom: 76px; right: 14px; left: 14px; max-width: none; }
  }
`;
