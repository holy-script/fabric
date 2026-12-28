/**
 * Fabric HQ — Imperial Jade, Kintsugi Gold & Dehua White Porcelain Design System
 *
 * Authentic Qinglü Shanshui (blue-green & gold mineral landscape) + Rimpa Gold-Leaf Screen
 * + Dehua White Porcelain + Kintsugi Gold Lacquer harmony across BOTH themes:
 * - Dark Default:  "Imperial Jade & Gold Lacquer"   (#0B1210 / #111C19 / #182723)
 * - Light Default: "Dehua Porcelain & Celadon Jade" (#ECEAE3 / #F2F0E8 / #E1E6DF)
 * Typography: Instrument Serif · Space Grotesk · Fira Code
 */

export const SUNDAY_STUDIO_CSS = `
  :root {
    --bg: #0B1210;
    --surface: #111C19;
    --surface-2: #182723;
    --border: rgba(235, 200, 110, 0.28);
    --border-strong: rgba(235, 200, 110, 0.58);
    --gold: #EBC86E;
    --jade: #5CE0B2;
    --porcelain: #F4F1E8;
    --peach: #EE8472;
    --matcha: #5CE0B2;
    --peri: #7ED4CA;
    --butter: #EBC86E;
    --danger: #FF8C94;
    --text: #F4F1E8;
    --muted: #B2C3BC;
    --seal: #EE8472;
    --glaze-line: rgba(92, 224, 178, 0.24);
    --porcelain-rim: rgba(244, 241, 232, 0.16);
    --gold-grad: linear-gradient(135deg, #F3D98C 0%, #D9AB45 50%, #F5E0A3 100%);
    --jade-gold-grad: linear-gradient(90deg, #5CE0B2 0%, #EBC86E 100%);
    --shadow: 0 12px 34px rgba(3, 8, 6, 0.58), 0 2px 8px rgba(0, 0, 0, 0.35);
    --shadow-sm: 0 3px 12px rgba(3, 8, 6, 0.42);
    --ease: cubic-bezier(0.22, 1, 0.36, 1);
    --radius: 10px;
    --radius-sm: 7px;
    --sidebar-w: 268px;
    --font-display: 'Instrument Serif', Georgia, 'Times New Roman', serif;
    --font-body: 'Space Grotesk', system-ui, -apple-system, sans-serif;
    --font-mono: 'Fira Code', ui-monospace, SFMono-Regular, monospace;
  }

  [data-theme="light"] {
    --bg: #ECEAE3;
    --surface: #F2F0E8;
    --surface-2: #E1E6DF;
    --border: rgba(178, 131, 38, 0.34);
    --border-strong: rgba(178, 131, 38, 0.62);
    --gold: #845D0E;
    --jade: #16684E;
    --porcelain: #F2F0E8;
    --peach: #A33127;
    --matcha: #16684E;
    --peri: #1A5C61;
    --butter: #845D0E;
    --danger: #9B2330;
    --text: #13211D;
    --muted: #3D524B;
    --seal: #A33127;
    --glaze-line: rgba(22, 104, 78, 0.22);
    --porcelain-rim: rgba(255, 252, 244, 0.8);
    --gold-grad: linear-gradient(135deg, #D8B154 0%, #B28326 52%, #E9CA79 100%);
    --jade-gold-grad: linear-gradient(90deg, #16684E 0%, #C59632 100%);
    --shadow: 0 6px 22px rgba(19, 33, 29, 0.08), 0 1px 4px rgba(178, 131, 38, 0.09);
    --shadow-sm: 0 2px 8px rgba(19, 33, 29, 0.06);
  }

  *, *::before, *::after { box-sizing: border-box; }
  html {
    margin: 0; padding: 0;
    background-color: var(--bg);
    overflow-x: clip;
  }
  body {
    margin: 0; padding: 0;
    min-height: 100vh;
    background-color: var(--bg);
    background-image:
      radial-gradient(ellipse at 14% 6%, rgba(92, 224, 178, 0.10), transparent 44%),
      radial-gradient(ellipse at 86% 12%, rgba(235, 200, 110, 0.11), transparent 42%),
      radial-gradient(ellipse at 78% 92%, rgba(92, 224, 178, 0.08), transparent 48%),
      radial-gradient(ellipse at 20% 88%, rgba(235, 200, 110, 0.07), transparent 46%);
    color: var(--text);
    font-family: var(--font-body);
    font-size: 14px;
    line-height: 1.55;
    -webkit-font-smoothing: antialiased;
    transition: background-color 0.28s ease, color 0.28s ease;
    overflow-x: clip;
  }
  [data-theme="light"] body {
    background-image:
      radial-gradient(ellipse at 10% 8%, rgba(22, 104, 78, 0.065), transparent 44%),
      radial-gradient(ellipse at 90% 10%, rgba(178, 131, 38, 0.08), transparent 44%),
      radial-gradient(ellipse at 84% 92%, rgba(22, 104, 78, 0.05), transparent 46%);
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
    letter-spacing: 0.17em;
    text-transform: uppercase;
    color: var(--gold);
    line-height: 1.2;
  }

  /* ── Ambient Atmosphere Layer (Gold-Leaf Motes & Porcelain Cloud Wisps) ── */
  #porcelainAtmosphere {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 0;
    overflow: hidden;
  }
  .gold-mote {
    position: absolute;
    bottom: -16px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(243, 217, 140, 0.85) 0%, rgba(235, 200, 110, 0.25) 55%, transparent 100%);
    opacity: 0;
    animation: moteRise linear infinite;
    will-change: transform, opacity;
  }
  [data-theme="light"] .gold-mote {
    background: radial-gradient(circle, rgba(178, 131, 38, 0.42) 0%, rgba(216, 177, 84, 0.16) 60%, transparent 100%);
  }
  .mist-wisp {
    position: absolute;
    width: 520px;
    height: 140px;
    opacity: 0.06;
    color: var(--porcelain);
    animation: mistDrift 48s ease-in-out infinite alternate;
    will-change: transform;
  }
  [data-theme="light"] .mist-wisp { color: var(--jade); opacity: 0.05; }
  .mist-wisp.w1 { top: 8%; left: -80px; }
  .mist-wisp.w2 { bottom: 10%; right: -100px; animation-duration: 58s; animation-direction: alternate-reverse; }

  /* ── Keyframe Animations ── */
  @keyframes fadeSlide {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }
  @keyframes popToast {
    from { opacity: 0; transform: translateY(12px) scale(0.96); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes jadeBreath {
    0%, 100% { box-shadow: 0 0 0 0 rgba(92, 224, 178, 0.34), 0 0 0 4px rgba(235, 200, 110, 0.14); }
    50% { box-shadow: 0 0 0 6px rgba(92, 224, 178, 0.06), 0 0 18px 2px rgba(235, 200, 110, 0.24); }
  }
  @keyframes dotPulse {
    0%, 100% { box-shadow: 0 0 0 0 rgba(92, 224, 178, 0.55); transform: scale(1); }
    50% { box-shadow: 0 0 0 6px rgba(92, 224, 178, 0); transform: scale(1.12); }
  }
  @keyframes goldGlint {
    0% { background-position: -200% 0; }
    100% { background-position: 200% 0; }
  }
  @keyframes moteRise {
    0% { transform: translateY(0) translateX(0) scale(0.8); opacity: 0; }
    14% { opacity: 0.72; }
    82% { opacity: 0.35; }
    100% { transform: translateY(-108vh) translateX(28px) scale(1.1); opacity: 0; }
  }
  @keyframes mistDrift {
    0% { transform: translateX(-20px) translateY(0); }
    100% { transform: translateX(48px) translateY(-10px); }
  }
  @keyframes sealRipple {
    0% { transform: translate(-50%, -50%) scale(0.2); opacity: 0.85; }
    100% { transform: translate(-50%, -50%) scale(2.8); opacity: 0; }
  }
  @keyframes orbPulse {
    0% { transform: scale(1); box-shadow: 0 0 0 0 rgba(235, 200, 110, 0.7); }
    50% { transform: scale(1.09); box-shadow: 0 0 0 14px rgba(235, 200, 110, 0); }
    100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(235, 200, 110, 0); }
  }

  /* ── Tactile Ceramic Buttons & Inputs ── */
  button, .btn {
    position: relative;
    overflow: hidden;
    font-family: var(--font-body);
    font-weight: 500;
    font-size: 12.5px;
    letter-spacing: 0.015em;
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
    transition: transform 0.18s var(--ease), background 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
    white-space: nowrap;
  }
  button svg, .btn svg { width: 15px; height: 15px; flex-shrink: 0; }
  button:hover:not(.btn-peach):not(.btn-matcha):not(.btn-peri):not(.btn-butter):not(.btn-danger):not(.btn-ghost):not(.chip),
  .btn:hover:not(.btn-peach):not(.btn-matcha):not(.btn-peri):not(.btn-butter):not(.btn-danger):not(.btn-ghost):not(.chip) {
    border-color: var(--border-strong);
    background: var(--surface-2);
    transform: translateY(-1px);
    box-shadow: var(--shadow-sm);
  }
  button:active, .btn:active { transform: translateY(0) scale(0.97); }
  button:disabled { opacity: 0.5; cursor: not-allowed; transform: none; }

  .seal-ripple-ring {
    position: absolute;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: 2px solid var(--gold);
    background: radial-gradient(circle, rgba(238, 132, 114, 0.45), transparent 68%);
    pointer-events: none;
    animation: sealRipple 0.62s var(--ease) forwards;
    z-index: 4;
  }

  .btn-peach { background: var(--peach); color: #0B1210; border-color: rgba(235, 200, 110, 0.35); }
  .btn-matcha { background: var(--matcha); color: #0B1210; border-color: rgba(244, 241, 232, 0.25); }
  .btn-peri { background: var(--peri); color: #0B1210; border-color: rgba(235, 200, 110, 0.35); }
  .btn-butter { background: var(--butter); color: #0B1210; border-color: rgba(244, 241, 232, 0.32); }
  .btn-danger { background: rgba(255, 140, 148, 0.14); color: var(--danger); border-color: rgba(255, 140, 148, 0.42); }
  [data-theme="light"] .btn-peach { color: #F2F0E8; border-color: transparent; }
  [data-theme="light"] .btn-matcha { color: #F2F0E8; border-color: transparent; }
  [data-theme="light"] .btn-peri { color: #F2F0E8; border-color: transparent; }
  [data-theme="light"] .btn-butter { color: #F2F0E8; border-color: transparent; }
  [data-theme="light"] .btn-danger { background: rgba(155, 35, 48, 0.09); color: var(--danger); border-color: rgba(155, 35, 48, 0.36); }

  .btn-peach:hover, .btn-matcha:hover, .btn-peri:hover, .btn-butter:hover {
    filter: brightness(1.07);
    transform: translateY(-1px);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.22), 0 0 0 1px var(--border-strong);
  }
  .btn-danger:hover { filter: brightness(0.96); transform: translateY(-1px); }
  .btn-ghost { background: transparent; border-color: transparent; color: var(--muted); }
  .btn-ghost:hover { background: var(--surface-2); color: var(--text); border-color: var(--border); box-shadow: none; }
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
    transition: border-color 0.16s ease, box-shadow 0.16s ease;
  }
  input:focus, select:focus, textarea:focus {
    border-color: var(--border-strong);
    box-shadow: 0 0 0 2px rgba(92, 224, 178, 0.2), 0 0 0 1px var(--gold);
  }
  textarea { font-family: var(--font-mono); font-size: 12.5px; line-height: 1.6; resize: vertical; }

  /* ── Layout Shell ── */
  .app-shell {
    position: relative;
    z-index: 1;
    display: flex;
    min-height: 100vh;
  }

  .sidebar {
    width: var(--sidebar-w);
    background: linear-gradient(180deg, var(--surface) 0%, var(--bg) 100%);
    border-right: 1px solid var(--border);
    padding: 26px 18px 22px;
    display: flex;
    flex-direction: column;
    gap: 20px;
    position: sticky;
    top: 0;
    height: 100vh;
    flex-shrink: 0;
    box-shadow: inset -1px 0 0 var(--glaze-line);
  }
  [data-theme="light"] .sidebar {
    background: linear-gradient(180deg, var(--surface) 0%, #E9E7DF 100%);
  }
  .brand-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 6px 18px;
    border-bottom: 1px solid var(--border);
  }
  .companion-orb {
    position: relative;
    width: 48px; height: 48px;
    border-radius: 50%;
    overflow: hidden;
    border: 2px solid var(--gold);
    padding: 2px;
    flex-shrink: 0;
    background: var(--porcelain);
    cursor: pointer;
    animation: jadeBreath 4.2s ease-in-out infinite;
    transition: transform 0.28s var(--ease);
  }
  .companion-orb:hover { transform: scale(1.08) rotate(3deg); }
  .companion-orb.speaking { animation: orbPulse 0.7s var(--ease); }
  .companion-orb img { width: 100%; height: 100%; object-fit: cover; border-radius: 50%; display: block; }
  .companion-whisper {
    position: absolute;
    left: 6px;
    right: 6px;
    top: 66px;
    z-index: 50;
    background: var(--surface-2);
    border: 1px solid var(--border-strong);
    border-left: 3px solid var(--gold);
    border-radius: 8px;
    padding: 9px 12px;
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--text);
    box-shadow: var(--shadow);
    opacity: 0;
    pointer-events: none;
    transform: translateY(-6px);
    transition: opacity 0.25s ease, transform 0.25s var(--ease);
  }
  .companion-whisper.show { opacity: 1; transform: translateY(0); }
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
    font-size: 9.5px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--gold);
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
    border-radius: 7px;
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
  .nav-item:hover { background: var(--surface-2); color: var(--text); border-color: var(--glaze-line); border-left-color: var(--jade); transform: none; box-shadow: none; }
  .nav-item.active {
    background: var(--surface-2);
    color: var(--text);
    border-color: var(--border);
    border-left-color: var(--gold);
    font-weight: 600;
    box-shadow: var(--shadow-sm), inset 0 1px 0 var(--porcelain-rim);
  }
  .nav-item.active svg { color: var(--jade); opacity: 1; }
  .nav-seal {
    margin-left: auto;
    font-family: var(--font-display);
    font-size: 12.5px;
    color: var(--muted);
    opacity: 0.65;
  }
  .nav-item.active .nav-seal { color: var(--gold); opacity: 1; }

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
    padding: 30px 44px 96px;
    max-width: 1400px;
    margin: 0 auto;
    width: 100%;
  }

  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    margin-bottom: 24px;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--border);
    flex-wrap: wrap;
  }
  .topbar-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 5px 12px;
    border-radius: 999px;
    font-family: var(--font-mono);
    font-size: 11px;
    letter-spacing: 0.04em;
    font-weight: 500;
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text);
    box-shadow: inset 0 1px 0 var(--porcelain-rim);
  }
  .status-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
  .status-dot.ok { background: var(--jade); animation: dotPulse 2.8s ease-in-out infinite; }
  .status-dot.warn { background: var(--gold); }
  .status-dot.err { background: var(--danger); }

  /* ── Porcelain Ceramic Medallions (10+ tactile discs) ── */
  .motif-medallion {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    overflow: hidden;
    flex-shrink: 0;
    padding: 2px;
    background: var(--porcelain);
    border: 1.5px solid var(--gold);
    box-shadow: 0 0 0 2px var(--glaze-line), var(--shadow-sm);
    transition: transform 0.28s var(--ease), box-shadow 0.28s ease;
    transform-style: preserve-3d;
  }
  .motif-medallion.sm { width: 34px; height: 34px; }
  .motif-medallion.lg { width: 54px; height: 54px; border-width: 2px; }
  .motif-medallion img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: 50%;
    display: block;
    transition: transform 0.35s var(--ease);
  }
  .motif-medallion:hover {
    transform: translateY(-2px) scale(1.07);
    box-shadow: 0 0 0 3px var(--glaze-line), 0 0 14px rgba(235, 200, 110, 0.38), var(--shadow);
  }
  .motif-medallion:hover img { transform: scale(1.08); }

  /* ── Museum-Grade Jade, Gold & Porcelain Plaque Cards (with cursor glaze sheen) ── */
  .card, .kpi-card, .report-reader, .kb-card {
    --mx: 50%;
    --my: 0%;
    position: relative;
    overflow: hidden;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: var(--shadow), inset 0 1px 0 var(--porcelain-rim), inset 0 0 0 1px var(--glaze-line);
    animation: fadeSlide 0.32s var(--ease) both;
  }
  .card::before, .kpi-card::before, .report-reader::before, .kb-card::before {
    content: '';
    position: absolute;
    inset: 0;
    background: radial-gradient(360px circle at var(--mx) var(--my), rgba(235, 200, 110, 0.13), rgba(92, 224, 178, 0.05) 38%, transparent 66%);
    opacity: 0;
    transition: opacity 0.28s ease;
    pointer-events: none;
    z-index: 0;
  }
  [data-theme="light"] .card::before,
  [data-theme="light"] .kpi-card::before,
  [data-theme="light"] .report-reader::before,
  [data-theme="light"] .kb-card::before {
    background: radial-gradient(340px circle at var(--mx) var(--my), rgba(216, 177, 84, 0.16), rgba(22, 104, 78, 0.04) 40%, transparent 66%);
  }
  .card:hover::before, .kpi-card:hover::before, .report-reader:hover::before, .kb-card:hover::before {
    opacity: 1;
  }
  .card > *, .kpi-card > *, .report-reader > *, .kb-card > * { position: relative; z-index: 1; }

  .card { padding: 24px 26px; }
  .card-accent-top { border-top: 2px solid var(--gold); }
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
    padding-bottom: 11px;
    border-bottom: 1px solid var(--glaze-line);
  }
  .card-title-left { display: flex; align-items: center; gap: 11px; }
  .card-title-left svg { width: 17px; height: 17px; color: var(--jade); flex-shrink: 0; }
  .card-title h3 {
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 400;
    line-height: 1.12;
  }

  .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
  .grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }
  .grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 18px; }
  .stack { display: flex; flex-direction: column; gap: 16px; }
  .row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .between { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; }

  /* ── Hanko Seal, Kintsugi Corner Ornaments & Shimmering Dividers ── */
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
    background: rgba(238, 132, 114, 0.10);
  }
  .hanko-seal-lg { width: 32px; height: 32px; font-size: 18px; border-width: 2px; }

  .corner-ornament {
    position: absolute;
    width: 26px;
    height: 26px;
    color: var(--gold);
    opacity: 0.72;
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
    margin: 4px 0;
  }
  .porcelain-divider::before,
  .porcelain-divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: linear-gradient(90deg, transparent, var(--border-strong), var(--glaze-line), transparent);
    background-size: 220% 100%;
    animation: goldGlint 9s linear infinite;
  }
  .porcelain-divider svg { width: 52px; height: 16px; color: var(--gold); opacity: 0.85; flex-shrink: 0; }

  /* ── Panoramic Hero Showcase Banners (ALL 6 workspaces — crisp in Dark AND Light!) ── */
  .hero-banner {
    position: relative;
    border-radius: 12px;
    overflow: hidden;
    border: 1.5px solid var(--border-strong);
    box-shadow: var(--shadow), inset 0 0 0 3px var(--surface), inset 0 0 0 4px var(--glaze-line);
    min-height: 278px;
    display: flex;
    align-items: center;
    padding: 36px 42px;
    background: var(--surface);
  }
  .hero-banner img.bg-art {
    position: absolute;
    inset: -14px;
    width: calc(100% + 28px);
    height: calc(100% + 28px);
    object-fit: cover;
    object-position: right 62%;
    opacity: 0.96;
    pointer-events: none;
    transform: translate3d(var(--px, 0px), var(--py, 0px), 0);
    transition: transform 0.25s ease-out;
    will-change: transform;
  }
  [data-theme="dark"] .hero-banner img.bg-art,
  :root:not([data-theme="light"]) .hero-banner img.bg-art {
    opacity: 0.96;
    filter: saturate(1.14) contrast(1.04);
  }
  .hero-overlay {
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, var(--surface) 0%, var(--surface) 28%, rgba(17, 28, 25, 0.82) 44%, rgba(17, 28, 25, 0.14) 64%, transparent 78%);
    pointer-events: none;
    z-index: 1;
  }
  [data-theme="light"] .hero-overlay {
    background: linear-gradient(90deg, var(--surface) 0%, var(--surface) 30%, rgba(242, 240, 232, 0.78) 46%, transparent 68%);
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
    font-size: 48px;
    font-weight: 400;
    line-height: 1.04;
    letter-spacing: -0.02em;
    color: var(--text);
  }
  .hero-sub {
    color: var(--muted);
    font-size: 14.5px;
    line-height: 1.52;
    max-width: 440px;
  }
  /* Ensure dark-mode hero left typography sits on solid obsidian-jade mask for bright readability */
  :root:not([data-theme="light"]) .hero-content {
    text-shadow: 0 2px 14px rgba(11, 18, 16, 0.75);
  }

  /* ── Workspace Panoramic Art Banners (Twin, Vault, Memory, Ops, Settings) ── */
  .ws-art-banner {
    position: relative;
    border-radius: 12px;
    overflow: hidden;
    border: 1.5px solid var(--border-strong);
    box-shadow: var(--shadow), inset 0 0 0 3px var(--surface), inset 0 0 0 4px var(--glaze-line);
    min-height: 174px;
    display: flex;
    align-items: center;
    padding: 28px 36px;
    background: var(--surface);
  }
  .ws-art-banner img.ws-bg {
    position: absolute;
    inset: -12px;
    width: calc(100% + 24px);
    height: calc(100% + 24px);
    object-fit: cover;
    object-position: right 56%;
    opacity: 0.96;
    pointer-events: none;
    transform: translate3d(var(--px, 0px), var(--py, 0px), 0);
    transition: transform 0.25s ease-out;
    will-change: transform;
  }
  .ws-art-banner.koi { min-height: 192px; }
  .ws-art-banner.koi img.ws-bg { object-position: right 86%; }
  .ws-art-banner.ops { min-height: 198px; }
  .ws-art-banner.ops img.ws-bg { object-position: right 44%; }
  :root:not([data-theme="light"]) .ws-art-banner img.ws-bg {
    opacity: 0.96;
    filter: saturate(1.16) contrast(1.04);
  }
  .ws-art-overlay {
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, var(--surface) 0%, var(--surface) 30%, rgba(17, 28, 25, 0.84) 48%, rgba(17, 28, 25, 0.14) 68%, transparent 82%);
    pointer-events: none;
    z-index: 1;
  }
  [data-theme="light"] .ws-art-overlay {
    background: linear-gradient(90deg, var(--surface) 0%, var(--surface) 32%, rgba(242, 240, 232, 0.72) 50%, transparent 72%);
  }
  .ws-art-banner.indigo {
    background: #0B1412;
    border-color: rgba(235, 200, 110, 0.58);
    min-height: 204px;
  }
  .ws-art-banner.indigo img.ws-bg { opacity: 0.96; object-position: right 42%; filter: saturate(1.18) contrast(1.06); }
  .ws-art-banner.indigo .ws-art-overlay {
    background: linear-gradient(90deg, #0B1412 0%, #0B1412 32%, rgba(11, 20, 18, 0.76) 52%, transparent 76%);
  }
  .ws-art-banner.indigo h2,
  .ws-art-banner.indigo .ws-banner-sub { color: #F4F1E8; }
  .ws-art-banner.indigo .ws-banner-sub { color: #B8C8C1; }
  .ws-art-banner.indigo .kicker { color: #EBC86E; }
  .ws-art-banner.indigo .hanko-seal {
    border-color: #EE8472;
    color: #EE8472;
    background: rgba(238, 132, 114, 0.16);
  }
  .ws-art-content {
    position: relative;
    z-index: 2;
    max-width: 620px;
    display: flex;
    flex-direction: column;
    gap: 9px;
  }
  .ws-art-content h2 {
    font-family: var(--font-display);
    font-size: 36px;
    line-height: 1.06;
    font-weight: 400;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .ws-banner-sub { font-size: 13.5px; color: var(--muted); max-width: 480px; }

  /* ── Editorial KPI Plaques (with porcelain ceramic medallions!) ── */
  .kpi-card {
    border-top: 2px solid var(--gold);
    padding: 20px 22px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    transition: transform 0.22s var(--ease), border-color 0.22s ease;
  }
  .kpi-card:hover { transform: translateY(-2px); border-color: var(--border-strong); }
  .kpi-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .kpi-num {
    font-family: var(--font-display);
    font-size: 38px;
    font-weight: 400;
    line-height: 1;
    color: var(--text);
    padding-bottom: 8px;
    border-bottom: 1px solid var(--glaze-line);
    margin: 2px 0;
  }
  .kpi-label { font-size: 12px; color: var(--muted); font-weight: 500; }

  /* ── Report Reader ── */
  .report-reader {
    border-top: 2px solid var(--gold);
    padding: 26px 30px;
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
    color: var(--gold);
  }
  .report-reader-body b, .report-reader-body strong { color: var(--jade); }
  .report-reader-body a { color: var(--gold); text-decoration: underline; }

  /* ── Chips & Living Jade-to-Gold Ink-Brush Meters ── */
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    border-radius: 999px;
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.02em;
    background: var(--surface-2);
    border: 1px solid var(--border);
    color: var(--muted);
  }
  .chip.peach { color: var(--peach); border-color: rgba(238, 132, 114, 0.42); }
  .chip.matcha { color: var(--matcha); border-color: rgba(92, 224, 178, 0.42); }
  .chip.peri { color: var(--peri); border-color: rgba(126, 212, 202, 0.42); }
  .chip.butter { color: var(--butter); border-color: rgba(235, 200, 110, 0.46); }
  .chip.active { background: var(--peri); color: #0B1210; border-color: transparent; cursor: pointer; }
  [data-theme="light"] .chip.peach { border-color: rgba(163, 49, 39, 0.34); }
  [data-theme="light"] .chip.matcha { border-color: rgba(22, 104, 78, 0.34); }
  [data-theme="light"] .chip.peri { border-color: rgba(26, 92, 97, 0.34); }
  [data-theme="light"] .chip.butter { border-color: rgba(132, 93, 14, 0.34); }
  [data-theme="light"] .chip.active { background: var(--peri); color: #F2F0E8; border-color: transparent; }

  .meter {
    height: 8px;
    border-radius: 999px;
    background: var(--bg);
    overflow: hidden;
    border: 1px solid var(--border);
  }
  .meter > span {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, var(--jade), var(--gold), var(--jade));
    background-size: 200% 100%;
    animation: goldGlint 7s linear infinite;
    transition: width 0.45s var(--ease);
  }

  .list-item {
    padding: 14px 16px;
    border-radius: var(--radius-sm);
    background: var(--bg);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 8px;
    transition: border-color 0.16s ease, transform 0.16s var(--ease);
  }
  .list-item:hover { border-color: var(--border-strong); transform: translateX(2px); }
  .list-item .row { gap: 6px; }
  .list-item .btn-sm { padding: 5px 10px; font-size: 11.5px; }

  .kb-card {
    padding: 20px;
    border-top: 2px solid var(--gold);
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 9px;
    transition: transform 0.2s var(--ease), border-color 0.2s ease, box-shadow 0.2s ease;
  }
  .kb-card:hover {
    transform: translateY(-3px);
    border-color: var(--border-strong);
    box-shadow: var(--shadow), 0 0 18px rgba(235, 200, 110, 0.16);
  }
  .kb-card-title {
    font-family: var(--font-display);
    font-size: 21px;
    line-height: 1.2;
    color: var(--text);
  }

  .workspace-pane { display: none; }
  .workspace-pane.active { display: flex; flex-direction: column; gap: 24px; }
  .workspace-pane.active > * { animation: fadeSlide 0.34s var(--ease) both; }
  .workspace-pane.active > *:nth-child(2) { animation-delay: 0.04s; }
  .workspace-pane.active > *:nth-child(3) { animation-delay: 0.08s; }
  .workspace-pane.active > *:nth-child(4) { animation-delay: 0.12s; }

  /* ── Modals & Cmd+K ── */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(8, 14, 12, 0.68);
    backdrop-filter: blur(8px);
    z-index: 60;
    display: none;
    align-items: center;
    justify-content: center;
    padding: 20px;
  }
  .modal-backdrop.open { display: flex; }
  .modal-card {
    background: var(--surface);
    border: 1.5px solid var(--border-strong);
    border-top: 3px solid var(--gold);
    border-radius: 12px;
    padding: 26px 28px;
    max-width: 720px;
    width: 100%;
    max-height: 86vh;
    overflow-y: auto;
    box-shadow: var(--shadow), inset 0 1px 0 var(--porcelain-rim);
    animation: fadeSlide 0.22s var(--ease);
  }
  .toast {
    position: fixed;
    bottom: 24px;
    right: 24px;
    z-index: 80;
    background: var(--surface-2);
    color: var(--text);
    border: 1px solid var(--border-strong);
    border-left: 3px solid var(--gold);
    border-radius: 8px;
    padding: 12px 18px;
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
    border-top: 1px solid var(--border-strong);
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
  .mobile-nav button.active { color: var(--gold); font-weight: 600; }

  /* ── Framed Imperial Jade & Porcelain Sign-In Sanctuary ── */
  .signin-wrap {
    position: relative;
    z-index: 1;
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 28px;
  }
  .signin-card {
    position: relative;
    max-width: 486px;
    width: 100%;
    background: var(--surface);
    border: 1.5px solid var(--border-strong);
    border-top: 3px solid var(--gold);
    border-radius: 14px;
    padding: 42px 38px 32px;
    box-shadow: var(--shadow), inset 0 0 0 6px var(--surface), inset 0 0 0 7px var(--glaze-line), inset 0 1px 0 var(--porcelain-rim);
    text-align: center;
    animation: fadeSlide 0.34s var(--ease);
  }
  .signin-medallions {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 16px;
    margin: 0 auto 20px;
  }
  .signin-art {
    width: 112px; height: 112px;
    border-radius: 50%;
    overflow: hidden;
    border: 2.5px solid var(--gold);
    padding: 4px;
    background: var(--porcelain);
    box-shadow: var(--shadow);
    animation: jadeBreath 4.2s ease-in-out infinite;
  }
  .signin-art img { width: 100%; height: 100%; object-fit: cover; border-radius: 50%; display: block; }

  /* ── Reduced Motion Accessibility ── */
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
    }
    #porcelainAtmosphere { display: none; }
  }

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
    .hero-banner { min-height: 236px; padding: 24px 22px; }
    .hero-banner img.bg-art { object-position: right bottom; opacity: 0.62; }
    .hero-overlay {
      background: linear-gradient(180deg, rgba(17, 28, 25, 0.80) 0%, rgba(17, 28, 25, 0.90) 56%, var(--surface) 100%);
    }
    [data-theme="light"] .hero-overlay {
      background: linear-gradient(180deg, rgba(242, 240, 232, 0.82) 0%, rgba(242, 240, 232, 0.92) 56%, var(--surface) 100%);
    }
    .hero-greeting { font-size: 36px; }
    .ws-art-banner { min-height: 152px; padding: 22px 22px; }
    .ws-art-overlay {
      background: linear-gradient(180deg, rgba(17, 28, 25, 0.42) 0%, var(--surface) 76%);
    }
    [data-theme="light"] .ws-art-overlay {
      background: linear-gradient(180deg, rgba(242, 240, 232, 0.36) 0%, var(--surface) 76%);
    }
    .ws-art-banner.indigo .ws-art-overlay {
      background: linear-gradient(180deg, rgba(11, 20, 18, 0.42) 0%, #0B1412 78%);
    }
    .ws-art-content h2 { font-size: 28px; }
    .card { padding: 18px 20px; }
    .toast { bottom: 76px; right: 14px; left: 14px; max-width: none; }
  }
`;
