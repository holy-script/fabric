/**
 * Local Playwright Visual Audit Script for Fabric HQ Porcelain UI
 * Usage: bun run scripts/visual-audit.ts
 */

import fs from "fs";
import path from "path";
import { renderMissionControlHtml, renderSignInHtml } from "../src/web/cockpit-ui.js";
import { loadCockpitAsset } from "../src/web/cockpit-api.js";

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
    { kind: "trade", at: iso(18), title: "Porcelain UI Rewrite (+2.0h)", detail: "B1 F1 J15 — Rebuilt museum ceramic plaque architecture & panoramic banners" },
    { kind: "cloud", at: iso(42), title: "ooda_morning_brief", detail: "Synthesized overnight deep-research brief on QStash watchdog reliability" },
    { kind: "cron", at: iso(95), title: "Cron: Hydration & Breath Check", detail: "ok · next Today 11:30 IST" },
    { kind: "music", at: iso(110), title: "Played: Rain on Cedar Eaves", detail: "FabricPipe sync · contemplative flow arc" },
  ],
};

const MOCK_MORNING_REPORT = {
  ok: true,
  html: `<h3>Morning Synthesis — Dec 28, 2026</h3>
<p><strong>Overnight Equilibrium:</strong> Three autonomous cycles completed quietly while you rested. No high-severity anomalies detected on Cloudflare Durable Object alarms or Upstash QStash deliveries.</p>
<p><strong>Key Finding — Porcelain Asset Caching:</strong> Adding explicit <code>?v=porcelain3</code> version tags and bumping the Service Worker cache to <code>fabric-hq-shell-v3</code> guarantees zero stale imagery across mobile PWA and desktop browsers.</p>
<p><strong>Recommended First Block (90 min):</strong> Complete final review of the <em>Bi-Temporal Graph</em> query latency and ship the updated Playwright visual critique report to <code>main</code>.</p>`,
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
    { title: "Celadon Glaze & Calm Interface Luminance", quadrant: "Funds", type: "design", takeaway: "Warm off-white ivory surfaces (#F3F0E8) prevent glare fatigue during multi-hour deep work.", sourceUrl: "#" },
  ],
  biTemporalGraph: {
    nodes: [
      { title: "4F Cybernetic Governor", state: "active", next_atom: "Calibrate excessive focus threshold > +3" },
      { title: "QStash Single-Source Cron Policy", state: "active", next_atom: "Zero vercel.json crons invariant" },
    ],
    edges: [
      { source_id: "porcelain_ui", relation: "elevates", target_id: "operator_calm", superseded_at: null },
    ],
  },
};

const MOCK_MEMORY = {
  ok: true,
  view: "memory",
  records: [
    { domain: "core", key: "fabric_constitution", title: "Fabric OS Constitution", content: "Minimize cognitive dispersion across Focus, Facts, Funds, and Feedback while honoring human calm and explicit agency." },
    { domain: "ops", key: "vercel_function_cap", title: "Vercel Hobby 12-Function Cap", content: "Strict invariant: never add new api/*.ts files. Route all new endpoints through vercel.json rewrites." },
    { domain: "study", key: "iitm_quiz1_plan", title: "IITM BS Quiz 1 Foundry", content: "179 parsed past exam questions spanning Computer Networks, Computer Systems Design, and BDBN." },
    { domain: "research", key: "porcelain_design_spec", title: "Porcelain & Celadon Design Spec", content: "Museums-grade Qinghua blue-and-white palette, Instrument Serif headings, Japanese Ma spacing, cinnabar hanko seals." },
  ],
  studyDecks: [
    { id: "cn", title: "Computer Networks — Quiz 1" },
    { id: "csd", title: "Computer Systems Design" },
    { id: "bdbn", title: "Big Data & Bio Networks" },
  ],
  dailyBetLog: null,
  errors: [],
};

const server = Bun.serve({
  port: 0,
  fetch(req) {
    const url = new URL(req.url);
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
      if (view === "ops") return Response.json({ ok: true, crons: [], sensors: [], sonicMind: MOCK_OVERVIEW.sonicMind, calendar: MOCK_OVERVIEW.calendar, instagram: { safe: true, paused: false } });
      if (view === "settings") return Response.json({ ok: true, publicUrl: "https://fabric-hq.vercel.app", cloudReachable: true, qstashConfigured: true, voiceBriefings: true });
      const action = url.searchParams.get("action");
      if (action === "twin_trigger_morning" || action === "twin_trigger_night_shift") {
        return Response.json(MOCK_MORNING_REPORT);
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
import os, time
from playwright.sync_api import sync_playwright

base = "${baseUrl}"
out = "${OUT_DIR}"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)

    def wait_fonts(page):
        page.wait_for_timeout(900)
        try:
            page.evaluate("() => document.fonts.ready")
        except Exception:
            pass
        page.wait_for_timeout(350)

    # 1. Sign-In Light
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2)
    page = ctx.new_page()
    page.goto(f"{base}/signin", wait_until="networkidle")
    wait_fonts(page)
    page.screenshot(path=f"{out}/01-signin-light.png", full_page=False)
    print("captured 01-signin-light.png")

    # 2. Lounge Light
    page.goto(f"{base}/dashboard", wait_until="networkidle")
    page.evaluate("() => { localStorage.setItem('fabric_hq_theme', 'light'); document.documentElement.setAttribute('data-theme', 'light'); }")
    wait_fonts(page)
    page.screenshot(path=f"{out}/02-lounge-light.png", full_page=True)
    print("captured 02-lounge-light.png")

    # 3. Lounge Dark (Midnight Lacquer) — via real button click
    page.click('#btnThemeToggle')
    page.wait_for_timeout(450)
    page.screenshot(path=f"{out}/03-lounge-dark.png", full_page=True)
    print("captured 03-lounge-dark.png")

    # Back to Light for remaining tabs — via real button click
    page.click('#btnThemeToggle')
    page.wait_for_timeout(350)

    # 4. Digital Twin Light (with Morning Report Reader populated)
    page.click('[data-ws="twin"]')
    page.wait_for_timeout(600)
    page.click('#btnTwinLoadMorning')
    page.wait_for_timeout(700)
    page.screenshot(path=f"{out}/04-twin-light.png", full_page=True)
    print("captured 04-twin-light.png")

    # 5. Knowledge Vault Light
    page.click('[data-ws="knowledge"]')
    page.wait_for_timeout(700)
    page.screenshot(path=f"{out}/05-knowledge-light.png", full_page=True)
    print("captured 05-knowledge-light.png")

    # 6. Memory & Journey Light
    page.click('[data-ws="memory"]')
    page.wait_for_timeout(700)
    page.screenshot(path=f"{out}/06-memory-light.png", full_page=True)
    print("captured 06-memory-light.png")
    ctx.close()

    # 7. Lounge Mobile Light (390x844)
    mctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    mpage = mctx.new_page()
    mpage.goto(f"{base}/dashboard", wait_until="networkidle")
    wait_fonts(mpage)
    mpage.screenshot(path=f"{out}/07-lounge-mobile-light.png", full_page=True)
    print("captured 07-lounge-mobile-light.png")
    mctx.close()

    browser.close()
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
console.log(`All screenshots saved to ${OUT_DIR}`);
