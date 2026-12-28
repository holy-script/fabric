/**
 * Local Playwright Visual Audit Script for Fabric HQ
 * Imperial Jade, Kintsugi Gold & Dehua White Porcelain — 10-View Dual-Mode Audit
 * Usage: bun run scripts/visual-audit.ts
 */

import fs from "fs";
import { renderMissionControlHtml, renderSignInHtml } from "../src/web/cockpit-ui.js";
import { loadCockpitAsset, buildServiceWorkerScript } from "../src/web/cockpit-api.js";
import {
  SKILL_TREE_BRANCHES,
  SKILL_TREE_SEED_NODES,
  SKILL_TREE_SEED_EDGES,
} from "../src/graph/seed-constellation.js";

const OUT_DIR = "/tmp/fabric-visual-audit";
fs.mkdirSync(OUT_DIR, { recursive: true });

const now = Date.now();
const iso = (minsAgo: number) => new Date(now - minsAgo * 60_000).toISOString();

const MOCK_OVERVIEW = {
  ok: true,
  view: "overview",
  generatedAt: iso(0),
  cloud: {
    configured: true,
    reachable: true,
    health: { ok: true, nightShiftMode: "approve" },
    pendingApprovalsCount: 1,
    questsCount: 3,
  },
  operator: {
    userId: "1131646846",
    activeSession: null,
    lastHumanSignalAt: iso(14),
    busyUntil: null,
    voiceBriefings: true,
    totalFocusHours: 482.5,
    totalFactsAcquired: 214,
    averageEnergyDelta: 1.4,
  },
  trades: {
    summary: {
      today: { focusHours: 4.5, tradesCount: 3, avgEnergyDelta: 1.3 },
      week: { focusHours: 28.5, tradesCount: 19, factsCount: 14 },
    },
    recent: [],
  },
  calendar: {
    available: true,
    events: [
      { title: "Deep Work — Distributed Systems", startTime: "10:00 – 12:00 IST" },
      { title: "Socratic Review & Walk", startTime: "17:30 – 18:15 IST" },
      { title: "Evening Trade Settlement", startTime: "21:30 – 21:45 IST" },
    ],
  },
  sonicMind: {
    songsCount: 142,
    playlistsCount: 9,
    ambientMood: "contemplative",
    recentTracks: [
      { videoId: "a1", title: "Shakuhachi in Morning Mist", artist: "Kyoto Sound Archive", accessDate: now - 35 * 60_000 },
      { videoId: "a2", title: "Rain on Cedar Eaves (Lo-Fi Tape)", artist: "Nujabes Tribute", accessDate: now - 110 * 60_000 },
      { videoId: "a3", title: "Goldberg Variations, BWV 988", artist: "Glenn Gould", accessDate: now - 240 * 60_000 },
    ],
    topPlaylists: [],
    lastSyncedAt: iso(35),
  },
  stream: [
    { kind: "trade", at: iso(18), title: "Imperial Jade & Gold Overhaul (+2.0h)", detail: "B1 F1 J15 — Rebuilt dual-mode mineral palette, kintsugi frames & living parallax" },
    { kind: "cloud", at: iso(42), title: "ooda_morning_brief", detail: "Synthesized overnight deep-research brief on QStash watchdog reliability" },
    { kind: "cron", at: iso(95), title: "Cron: Hydration & Breath Check", detail: "ok · next Today 11:30 IST" },
    { kind: "music", at: iso(110), title: "Played: Rain on Cedar Eaves", detail: "FabricPipe sync · contemplative flow arc" },
  ],
};

const MOCK_MORNING_REPORT = {
  ok: true,
  html: `<h3>Morning Synthesis — Dec 28, 2026</h3>
<p><strong>Overnight Equilibrium:</strong> Three autonomous cycles completed quietly while you rested. No high-severity anomalies detected on Cloudflare Durable Object alarms or Upstash QStash deliveries.</p>
<p><strong>Key Finding — Imperial Jade &amp; Kintsugi Caching:</strong> All 16 porcelain-jade-gold artworks now serve under <code>?v=jade4</code> with Service Worker cache <code>fabric-hq-shell-v4</code> (1.49 MB total).</p>
<p><strong>Recommended First Block (90 min):</strong> Complete final review of the <em>Bi-Temporal Graph</em> query latency and verify the dual-mode Playwright visual audit.</p>`,
};

const MOCK_TWIN = {
  ok: true,
  view: "twin",
  cloudReachable: true,
  health: { ok: true, nightShiftMode: "approve" },
  quests: [
    { id: "q1", slug: "qstash-watchdog-audit", title: "Audit QStash Watchdog Retry Semantics", priority: 9, status: "queued", last_summary: "Cross-check exponential backoff and dead-letter alerting across 15m OODA ticks." },
    { id: "q2", slug: "bitemporal-edge-pruning", title: "Bi-Temporal Edge Pruning Study", priority: 7, status: "paused", last_summary: "Design clean TTL policy for superseded knowledge edges older than 180 days." },
    { id: "q3", slug: "foci-breath-coherence", title: "FOCI Coherence Weekly Synthesis", priority: 6, status: "queued", last_summary: "Correlate afternoon focus sprints against diaphragmatic respiration steadiness." },
  ],
  quotas: {
    aggregateBurnPct: 24,
    providers: [
      { providerId: "gemini", label: "Gemini 2.5 Flash / Pro", utilizationPct: 31 },
      { providerId: "groq", label: "Groq Llama 3.3 70B", utilizationPct: 18 },
      { providerId: "openrouter", label: "OpenRouter Free Pool", utilizationPct: 12 },
      { providerId: "deepgram", label: "Deepgram Aura-1 TTS", utilizationPct: 22 },
      { providerId: "qstash", label: "Upstash QStash Daily", utilizationPct: 37 },
    ],
  },
  approvals: [
    { id: "ap1", status: "pending", title: "Promote New Morning Card Template", summary: "Replace compact bullet digest with full HTML Markdown briefing card on Telegram." },
  ],
  skills: [
    { slug: "deep-research", uses: 42 },
    { slug: "dream-consolidation", uses: 19 },
    { slug: "voice-briefing", uses: 28 },
    { slug: "graph-linker", uses: 64 },
  ],
  workspaceFiles: ["/constitution.md", "/sops/ooda.md", "/memory/dream-latest.md", "/sops/night-shift.md"],
  logs: [
    { kind: "ooda_tick", created_at: iso(15), detail: "Quiet window nominal; 0 escalations needed." },
    { kind: "dream_done", created_at: iso(180), detail: "Compiled 6 new graph synapses from yesterday's focus trades." },
    { kind: "quest_step", created_at: iso(240), detail: "Completed step 2/3 for qstash-watchdog-audit." },
  ],
};

const MOCK_KNOWLEDGE = {
  ok: true,
  view: "knowledge",
  total: 6,
  errors: [],
  items: [
    { title: "The Art of Negative Space (Ma)", quadrant: "Focus", type: "essay", takeaway: "Silence and empty porcelain glaze create visual weight where attention can actually rest.", notionUrl: "#", telegramUrl: "#", sourceUrl: "#", author: "studio_kyoto" },
    { title: "Aristotle's Doctrine of the Golden Mean", quadrant: "Facts", type: "concept", takeaway: "Virtue sits as a calibrated equilibrium between excess and deficiency across every domain.", notionUrl: "#", sourceUrl: "#" },
    { title: "Compound Attention Through Daily Rituals", quadrant: "Focus", type: "reel", takeaway: "Protect the first 90 minutes before reactive communication fragments working memory.", telegramUrl: "#", sourceUrl: "#" },
    { title: "Durable Object Alarm Reliability Patterns", quadrant: "Funds", type: "architecture", takeaway: "Combine passive cron watchdogs with idempotent state transitions to avoid duplicate runs.", notionUrl: "#" },
    { title: "Episodic Reflexion Loops for AI Agents", quadrant: "Feedback", type: "paper", takeaway: "Structured post-mortems distill raw execution traces into reusable heuristics.", notionUrl: "#", telegramUrl: "#" },
    { title: "Kintsugi Gold & Imperial Jade Contrast", quadrant: "Funds", type: "design", takeaway: "Burnished gold hairlines and emerald jade inner glazes bring luminous depth to obsidian lacquer.", sourceUrl: "#" },
  ],
  biTemporalGraph: {
    seededFallback: true,
    branches: SKILL_TREE_BRANCHES,
    nodes: SKILL_TREE_SEED_NODES,
    edges: SKILL_TREE_SEED_EDGES,
  },
};

const MOCK_MEMORY = {
  ok: true,
  view: "memory",
  records: [
    { domain: "core", key: "fabric_constitution", title: "Fabric OS Constitution", content: "Minimize cognitive dispersion across Focus, Facts, Funds, and Feedback while honoring human calm and explicit agency." },
    { domain: "ops", key: "vercel_function_cap", title: "Vercel Hobby 12-Function Cap", content: "Strict invariant: never add new api/*.ts files. Route all new endpoints through vercel.json rewrites." },
    { domain: "study", key: "iitm_quiz1_plan", title: "IITM BS Quiz 1 Foundry", content: "179 parsed past exam questions spanning Computer Networks, Computer Systems Design, and BDBN." },
    { domain: "research", key: "jade_porcelain_spec", title: "Imperial Jade & Porcelain Spec", content: "Qinglü Shanshui mineral palette, Instrument Serif headings, kintsugi gold bezels, cinnabar hanko seals." },
  ],
  studyDecks: [
    { id: "cn", title: "Computer Networks — Quiz 1" },
    { id: "csd", title: "Computer Systems Design" },
    { id: "bdbn", title: "Big Data & Bio Networks" },
  ],
  dailyBetLog: null,
  errors: [],
};

const MOCK_OPS = {
  ok: true,
  view: "ops",
  crons: [
    { id: "c1", key: "morning_brief", title: "Morning Synthesis Brief", enabled: true, schedule: "0 7 * * *" },
    { id: "c2", key: "hydration_check", title: "Hydration & Posture Check", enabled: true, interval: "2h" },
  ],
  sensors: [
    { source: "foci_ble", is_fresh: true, updated_at: iso(4) },
    { source: "macos_ambient", is_fresh: true, updated_at: iso(1) },
    { source: "android_adb", is_fresh: true, updated_at: iso(9) },
  ],
  sonicMind: MOCK_OVERVIEW.sonicMind,
  calendar: MOCK_OVERVIEW.calendar,
  instagram: { safe: true, paused: false },
};

const server = Bun.serve({
  port: 0,
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/sw.js") {
      return new Response(buildServiceWorkerScript(), {
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Service-Worker-Allowed": "/",
        },
      });
    }
    if (url.pathname === "/signin") {
      return new Response(renderSignInHtml(), { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    if (url.pathname === "/dashboard" || url.pathname === "/") {
      return new Response(renderMissionControlHtml(), { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    if (url.pathname === "/api/dashboard") {
      const asset = url.searchParams.get("asset");
      if (asset) {
        const loaded = loadCockpitAsset(asset);
        if (loaded.ok && loaded.bytes) {
          return new Response(loaded.bytes, { headers: { "Content-Type": loaded.contentType || "application/octet-stream" } });
        }
        return new Response("Not found", { status: 404 });
      }
      const view = url.searchParams.get("view");
      if (view === "overview") return Response.json(MOCK_OVERVIEW);
      if (view === "twin") return Response.json(MOCK_TWIN);
      if (view === "knowledge") return Response.json(MOCK_KNOWLEDGE);
      if (view === "memory") return Response.json(MOCK_MEMORY);
      if (view === "ops") return Response.json(MOCK_OPS);
      if (view === "settings") return Response.json({ ok: true, publicUrl: "https://fabric-hq.vercel.app", cloudReachable: true, qstashConfigured: true, voiceBriefings: true });
      const action = url.searchParams.get("action");
      if (action === "twin_trigger_morning" || action === "twin_trigger_night_shift") {
        return Response.json(MOCK_MORNING_REPORT);
      }
      if (action === "workspace_read") {
        return Response.json({
          ok: true,
          writable: true,
          content: "# Fabric OS Constitution\n\n> Minimize cognitive dispersion across **Focus**, **Facts**, **Funds**, and **Feedback**.\n\n## Core Invariants\n- Upstash QStash only\n- **12/12** Vercel Hobby functions\n- Calm golden-celadon light mode\n\n| Pillar | Target |\n| --- | --- |\n| Focus | Deep Flow |\n| Facts | Grounded |\n",
        });
      }
      if (action === "quest_artifact") {
        return Response.json({
          ok: true,
          content: "# QStash Watchdog Audit\n\n- Verified exponential backoff\n- Added **dead-letter** escalation guard\n\n```ts\nconst retryDelay = Math.min(60_000, 1000 * 2 ** attempt);\n```\n",
        });
      }
      if (action === "study_deck_load") {
        return Response.json({
          ok: true,
          deck: { id: "cn", title: "Computer Networks — Quiz 1" },
          bank: {
            title: "Computer Networks",
            total: 2,
            questions: [
              { num: "1", type: "MCQ", text: "Which layer handles **logical addressing** and routing?", options: ["A. Network Layer", "B. Data Link Layer", "C. Transport Layer", "D. Physical Layer"], correct: ["A"], answer: "A. Network Layer (IP addresses & routing)." },
              { num: "2", type: "MCQ", text: "Which protocol uses a 3-way handshake?", options: ["A. UDP", "B. TCP", "C. ICMP", "D. ARP"], correct: ["B"], answer: "B. TCP (SYN, SYN-ACK, ACK)." },
            ],
          },
        });
      }
      if (action === "calendar_organize") {
        return Response.json({
          ok: true,
          dryRun: true,
          blocks: [
            { title: "Deep Focus Sprint (Morning)", category: "focus", durationMinutes: 90 },
            { title: "Study Deck Active Recall", category: "study", durationMinutes: 60 },
          ],
        });
      }
      const auth = url.searchParams.get("auth");
      if (auth === "status") return Response.json({ authenticated: true, method: "cookie", expiresAt: iso(-43200) });
      return Response.json({ ok: true });
    }
    return new Response("", { status: 204 });
  },
});

const baseUrl = `http://127.0.0.1:${server.port}`;
console.log(`Visual audit server listening at ${baseUrl}`);

const pyScript = `
import sys
from playwright.sync_api import sync_playwright

base = "${baseUrl}"
out = "${OUT_DIR}"
errors = []

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)

    def wait_fonts_and_imgs(page):
        page.wait_for_timeout(700)
        try:
            page.evaluate("() => document.fonts.ready")
        except Exception:
            pass
        page.wait_for_timeout(350)

    def check_images(page, label):
        res = page.evaluate("""() => {
            const imgs = Array.from(document.querySelectorAll('img'));
            return imgs.map(i => ({
                src: i.getAttribute('src') || '',
                complete: i.complete,
                naturalWidth: i.naturalWidth
            }));
        }""")
        broken = [r for r in res if not r['complete'] or r['naturalWidth'] == 0]
        if broken:
            print(f"BROKEN IMAGES in {label}: {broken}")
            errors.append(f"{label}: {len(broken)} broken images")
        else:
            print(f"  imgs OK ({len(res)} total) in {label}")

    def attach_error_listeners(page):
        page.on("pageerror", lambda err: errors.append(f"pageerror: {err}"))
        page.on("console", lambda msg: errors.append(f"console.error: {msg.text}") if msg.type == "error" else None)

    # Desktop context
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2)
    page = ctx.new_page()
    attach_error_listeners(page)

    # 1. Sign-In Light
    page.goto(f"{base}/signin", wait_until="networkidle")
    page.evaluate("() => { localStorage.setItem('fabric_hq_theme', 'light'); document.documentElement.setAttribute('data-theme', 'light'); }")
    wait_fonts_and_imgs(page)
    check_images(page, "01-signin-light")
    page.screenshot(path=f"{out}/01-signin-light.png", full_page=False)
    print("captured 01-signin-light.png")

    # 2. Sign-In Dark
    page.click('#btnThemeToggle')
    page.wait_for_timeout(350)
    page.screenshot(path=f"{out}/02-signin-dark.png", full_page=False)
    print("captured 02-signin-dark.png")

    # 3. Lounge Light
    page.goto(f"{base}/dashboard", wait_until="networkidle")
    page.evaluate("() => { localStorage.setItem('fabric_hq_theme', 'light'); document.documentElement.setAttribute('data-theme', 'light'); }")
    wait_fonts_and_imgs(page)
    check_images(page, "03-lounge-light")
    page.screenshot(path=f"{out}/03-lounge-light.png", full_page=True)
    print("captured 03-lounge-light.png")

    # 4. Lounge Dark (Imperial Jade & Kintsugi Gold)
    page.click('#btnThemeToggle')
    page.wait_for_timeout(450)
    page.screenshot(path=f"{out}/04-lounge-dark.png", full_page=True)
    print("captured 04-lounge-dark.png")

    # 5. Digital Twin Light (with Morning Report Reader populated)
    page.click('#btnThemeToggle') # back to light
    page.click('[data-ws="twin"]')
    page.wait_for_timeout(600)
    page.click('#btnTwinLoadMorning')
    page.wait_for_timeout(600)
    page.screenshot(path=f"{out}/05-twin-light.png", full_page=True)
    print("captured 05-twin-light.png")

    # 6. Digital Twin Dark
    page.click('#btnThemeToggle') # dark
    page.wait_for_timeout(450)
    page.screenshot(path=f"{out}/06-twin-dark.png", full_page=True)
    print("captured 06-twin-dark.png")

    # 7. Knowledge Vault Light
    page.click('#btnThemeToggle') # back to light
    page.click('[data-ws="knowledge"]')
    page.wait_for_timeout(650)
    page.screenshot(path=f"{out}/07-knowledge-light.png", full_page=True)
    print("captured 07-knowledge-light.png")

    # 8. Memory & Journey Light (with interactive Study Deck cards)
    page.click('[data-ws="memory"]')
    page.wait_for_timeout(650)
    page.screenshot(path=f"{out}/08-memory-light.png", full_page=True)
    print("captured 08-memory-light.png")

    # 9. Ops & Logs Light (QStash presets, IG Dropzone, Embedded Calendar)
    page.click('[data-ws="ops"]')
    page.wait_for_timeout(650)
    page.screenshot(path=f"{out}/09-ops-light.png", full_page=True)
    print("captured 09-ops-light.png")

    # 10. Ops & Logs Dark
    page.click('#btnThemeToggle') # dark
    page.wait_for_timeout(450)
    page.screenshot(path=f"{out}/10-ops-dark.png", full_page=True)
    print("captured 10-ops-dark.png")

    # Verify Quest Inspector modal, Study Deck quiz modal, Brain File Markdown preview, and Tour spotlight
    page.click('[data-ws="twin"]')
    page.wait_for_timeout(400)
    page.click('[data-wfile="/constitution.md"]')
    page.wait_for_timeout(300)
    md_html = page.inner_html('#workspaceEditorPreview')
    assert "<h1>" in md_html and "<table>" in md_html, f"Markdown preview failed: {md_html}"
    page.click('[data-qinspect="qstash-watchdog-audit"]')
    page.wait_for_timeout(400)
    page.screenshot(path=f"{out}/11-quest-inspector.png", full_page=False)
    page.click('#btnCloseModal')

    page.click('[data-ws="memory"]')
    page.wait_for_timeout(400)
    page.click('[data-deckstart="cn"]')
    page.wait_for_timeout(350)
    page.screenshot(path=f"{out}/12-study-quiz-modal.png", full_page=False)
    page.click('#btnCloseModal')

    page.click('#btnStartTour')
    page.wait_for_timeout(350)
    page.screenshot(path=f"{out}/13-tour-spotlight.png", full_page=False)
    page.click('#btnTourClose')

    # Verify banner image does NOT shift on pointermove, and DOES shift on scroll!
    before_hover = page.evaluate("() => getComputedStyle(document.querySelector('.hero-banner img.bg-art')).transform")
    page.mouse.move(200, 200)
    page.wait_for_timeout(120)
    page.mouse.move(1100, 400)
    page.wait_for_timeout(180)
    after_hover = page.evaluate("() => getComputedStyle(document.querySelector('.hero-banner img.bg-art')).transform")
    assert before_hover == after_hover, f"Banner shifted on pointermove! {before_hover} != {after_hover}"
    print("  pointermove invariance OK (zero hover shift)")

    page.evaluate("() => window.scrollTo(0, 420)")
    page.wait_for_timeout(450)
    after_scroll = page.evaluate("() => getComputedStyle(document.querySelector('.hero-banner img.bg-art')).transform")
    assert after_scroll != before_hover, f"Banner did not move on scroll! {before_hover} == {after_scroll}"
    print("  scroll parallax transform delta OK")
    page.screenshot(path=f"{out}/13-parallax-scroll.png", full_page=False)
    print("captured 13-parallax-scroll.png")
    page.evaluate("() => window.scrollTo(0, 0)")
    page.wait_for_timeout(200)

    # 3D Skill Tree Light & Dark Mode captures
    page.click('[data-ws="knowledge"]')
    page.wait_for_timeout(500)
    page.click('#btnKbModeGraph')
    page.wait_for_timeout(700)
    page.click('#btnThemeToggle') # light
    page.wait_for_timeout(400)
    page.screenshot(path=f"{out}/11-skilltree-light.png", full_page=False)
    print("captured 11-skilltree-light.png")

    page.click('#btnThemeToggle') # dark
    page.wait_for_timeout(400)
    page.screenshot(path=f"{out}/12-skilltree-dark.png", full_page=False)
    print("captured 12-skilltree-dark.png")

    # Also verify Settings banner loads cleanly
    page.click('[data-ws="settings"]')
    page.wait_for_timeout(500)
    check_images(page, "dashboard-all-tabs")
    ctx.close()

    # 10. Lounge Mobile Dark (390x844)
    mctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    mpage = mctx.new_page()
    attach_error_listeners(mpage)
    mpage.goto(f"{base}/dashboard", wait_until="networkidle")
    mpage.evaluate("() => { localStorage.setItem('fabric_hq_theme', 'dark'); document.documentElement.setAttribute('data-theme', 'dark'); }")
    wait_fonts_and_imgs(mpage)
    mpage.screenshot(path=f"{out}/10-lounge-mobile-dark.png", full_page=True)
    print("captured 10-lounge-mobile-dark.png")
    mctx.close()

    browser.close()

if errors:
    print("AUDIT ERRORS:", errors)
    sys.exit(1)
print("ZERO CONSOLE/IMAGE ERRORS — ALL 10 VIEWS CAPTURED!")
`;

const proc = Bun.spawn(["python3", "-c", pyScript], {
  stdout: "inherit",
  stderr: "inherit",
});
const exitCode = await proc.exited;
server.stop(true);
if (exitCode !== 0) {
  process.exit(exitCode);
}
console.log(`All 10 screenshots saved to ${OUT_DIR}`);
