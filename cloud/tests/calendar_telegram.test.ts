import { describe, expect, test } from "bun:test";
import {
  parseIcsEvents,
  evaluateCalendarSnapshot,
  fetchCalendarSnapshot,
} from "../src/calendar.js";
import {
  buildInlineKeyboardForDecision,
  escapeHtml,
  synthesizeOodaCard,
  sendTelegramHtmlCard,
} from "../src/telegram.js";
import { evaluateOodaTick } from "../src/ooda.js";
import { SEED_NODES, SEED_EDGES, buildSeedPayload } from "../scripts/seed.js";

describe("Calendar ICS Parser & Snapshot (Phase 2)", () => {
  test("parses UTC Z, TZID=Asia/Kolkata, all-day VALUE=DATE, and folded lines", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:utc-1",
      "SUMMARY:Deep Work",
      "  Block (Folded)",
      "DTSTART:20261227T043000Z",
      "DTEND:20261227T060000Z",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:ist-1",
      "SUMMARY:IITM Live Session",
      "DTSTART;TZID=Asia/Kolkata:20261227T113000",
      "DTEND;TZID=Asia/Kolkata:20261227T123000",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:allday-1",
      "SUMMARY:Holiday",
      "DTSTART;VALUE=DATE:20261227",
      "DTEND;VALUE=DATE:20261228",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const events = parseIcsEvents(ics, "Asia/Kolkata");
    expect(events.length).toBe(3);

    const utcEv = events.find((e) => e.uid === "utc-1")!;
    expect(utcEv.summary).toBe("Deep Work Block (Folded)");
    expect(utcEv.start.toISOString()).toBe("2026-12-27T04:30:00.000Z");
    expect(utcEv.end.toISOString()).toBe("2026-12-27T06:00:00.000Z");
    expect(utcEv.allDay).toBe(false);

    // 11:30 IST = 06:00 UTC, 12:30 IST = 07:00 UTC
    const istEv = events.find((e) => e.uid === "ist-1")!;
    expect(istEv.start.toISOString()).toBe("2026-12-27T06:00:00.000Z");
    expect(istEv.end.toISOString()).toBe("2026-12-27T07:00:00.000Z");

    const allDayEv = events.find((e) => e.uid === "allday-1")!;
    expect(allDayEv.allDay).toBe(true);

    // During UTC event (10:30 IST = 05:00 UTC): inEventNow = true
    const busySnap = evaluateCalendarSnapshot(
      events,
      new Date("2026-12-27T05:00:00.000Z")
    );
    expect(busySnap.inEventNow).toBe(true);
    expect(busySnap.currentEventSummary).toBe("Deep Work Block (Folded)");
    expect(busySnap.transitionReady).toBe(false);

    // OODA suppresses nudges when inEventNow is true
    const suppressed = evaluateOodaTick({
      now: new Date("2026-12-27T05:00:00.000Z"),
      hoursSinceHumanSignal: 8,
      freshSensors: [],
      starvedNodes: [],
      calendarSnapshot: busySnap,
    });
    expect(suppressed.shouldAct).toBe(false);
    expect(suppressed.action).toBe("noop");
    expect(suppressed.reason).toContain("Calendar event in progress: Deep Work Block (Folded)");

    // Empty calendar / no recent event: transitionReady must be false (no spam)
    const emptySnap = evaluateCalendarSnapshot([], new Date("2026-12-27T07:30:00.000Z"));
    expect(emptySnap.inEventNow).toBe(false);
    expect(emptySnap.transitionReady).toBe(false);
    expect(emptySnap.recentlyEndedSummary).toBeNull();
    expect(emptySnap.minutesSinceLastEventEnd).toBeNull();

    // Long idle window after event ended 30 min ago (13:00 IST = 07:30 UTC, IITM ended 07:00 UTC): transitionReady = false
    const clearLongIdleSnap = evaluateCalendarSnapshot(
      events,
      new Date("2026-12-27T07:30:00.000Z")
    );
    expect(clearLongIdleSnap.inEventNow).toBe(false);
    expect(clearLongIdleSnap.transitionReady).toBe(false);
    expect(clearLongIdleSnap.recentlyEndedSummary).toBeNull();

    // Event ended 10 min ago (12:40 IST = 07:10 UTC, IITM ended 07:00 UTC) + no upcoming event: transitionReady = true
    const justEndedSnap = evaluateCalendarSnapshot(
      events,
      new Date("2026-12-27T07:10:00.000Z")
    );
    expect(justEndedSnap.inEventNow).toBe(false);
    expect(justEndedSnap.transitionReady).toBe(true);
    expect(justEndedSnap.recentlyEndedSummary).toBe("IITM Live Session");
    expect(justEndedSnap.minutesSinceLastEventEnd).toBe(10);
  });

  test("degrades cleanly when GOOGLE_CALENDAR_ICS_URL is missing or unreachable", async () => {
    const missing = await fetchCalendarSnapshot(undefined);
    expect(missing.available).toBe(false);
    expect(missing.inEventNow).toBe(false);

    const broken = await fetchCalendarSnapshot("https://calendar.example.invalid/feed.ics", {
      fetcher: (async () => {
        throw new Error("Network down");
      }) as typeof fetch,
    });
    expect(broken.available).toBe(false);
    expect(broken.error).toContain("Network down");
  });
});

describe("Gemini HTML Cards & Bot API 9.4 Keyboards (Phase 2)", () => {
  test("escapes HTML safely, caps blockquote, and builds 2-per-row Bot API 9.4 keyboards", async () => {
    expect(escapeHtml("<script>alert('x&y')</script>")).toBe(
      "&lt;script&gt;alert(&#39;x&amp;y&#39;)&lt;/script&gt;"
    );

    const probeDecision = evaluateOodaTick({
      now: new Date("2026-12-27T05:00:00.000Z"), // 10:30 IST
      hoursSinceHumanSignal: 7.5,
      freshSensors: [],
      starvedNodes: [],
    });
    expect(probeDecision.action).toBe("state_probe");
    const probeKb = buildInlineKeyboardForDecision(probeDecision);
    expect(probeKb.inline_keyboard.length).toBeGreaterThanOrEqual(2);
    const probeCallbacks = probeKb.inline_keyboard
      .flat()
      .map((b) => b.callback_data);
    expect(probeCallbacks).toEqual([
      "probe:locked_in",
      "probe:drained",
      "probe:drifting",
      "probe:offline",
    ]);

    const nourishDecision = evaluateOodaTick({
      now: new Date("2026-12-27T05:00:00.000Z"),
      hoursSinceHumanSignal: 28,
      freshSensors: [],
      starvedNodes: [
        {
          id: "iitm-cn",
          title: "TCP & BBR <Lab>",
          state: "active",
          level: 2,
          evolution_status: "proven",
          what_works: "Packet diagrams",
          failure_mode: "Passive reading",
          next_atom: "Sketch AIMD sawtooth",
          refs: [],
          sessions_count: 1,
          last_touched_at: "2026-12-20T00:00:00Z",
          created_at: "2026-12-20T00:00:00Z",
          updated_at: "2026-12-20T00:00:00Z",
          tags: ["iitm"],
        },
      ],
    });
    const nourishKb = buildInlineKeyboardForDecision(nourishDecision);
    const nourishCallbacks = nourishKb.inline_keyboard
      .flat()
      .map((b) => b.callback_data);
    expect(nourishCallbacks).toEqual([
      "cp:done:iitm-cn",
      "cp:coast:iitm-cn",
      "cp:swap:iitm-cn",
      "cp:wild:iitm-cn",
      "cp:busy:2h:iitm-cn",
    ]);

    // Fallback HTML card when GEMINI_API_KEY is unset
    const fallbackCard = await synthesizeOodaCard({
      decision: nourishDecision,
      constitution: "Zero guilt. Protect flow.",
      calendarSummary: "Clear window for 90m",
      geminiApiKey: undefined,
    });
    expect(fallbackCard.source).toBe("template");
    expect(fallbackCard.html).toContain("&lt;Lab&gt;");
    expect(fallbackCard.html).toContain("<blockquote>");

    // Gemini card synthesis when key is provided
    const geminiCard = await synthesizeOodaCard({
      decision: nourishDecision,
      constitution: "Zero guilt. Protect flow.",
      geminiApiKey: "fake-key-for-test",
      fetcher: (async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: "<b>Gentle spark</b>\n<blockquote>Line 1\nLine 2\nLine 3 extra</blockquote>",
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        )) as typeof fetch,
    });
    expect(geminiCard.source).toBe("gemini");
    expect(geminiCard.html).toContain("<b>Gentle spark</b>");
    const bqMatch = geminiCard.html.match(/<blockquote>([\s\S]*?)<\/blockquote>/i);
    expect(bqMatch).toBeTruthy();
    expect(bqMatch![1].split("\n").length).toBeLessThanOrEqual(2);
  });

  test("sendTelegramHtmlCard retries without style on HTTP 400 preserving HTML, then falls back to plain text", async () => {
    const payloads: any[] = [];
    const okAfterStyleStrip = await sendTelegramHtmlCard({
      botToken: "tok",
      chatId: "12345",
      html: "<b>Hello</b>\n<blockquote>World</blockquote>",
      inlineKeyboard: {
        inline_keyboard: [
          [{ text: "Done", callback_data: "cp:done:x", style: "success" }],
        ],
      },
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || "{}"));
        payloads.push(body);
        if (payloads.length === 1) {
          return new Response("Bad Request: unsupported button style", { status: 400 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });
    expect(okAfterStyleStrip.sent).toBe(true);
    expect(okAfterStyleStrip.mode).toBe("html_no_style");
    expect(payloads.length).toBe(2);
    expect(payloads[1].parse_mode).toBe("HTML");
    expect(payloads[1].reply_markup.inline_keyboard[0][0].style).toBeUndefined();

    // If HTML also returns 400, fall back to plain text
    const payloads2: any[] = [];
    const plainRes = await sendTelegramHtmlCard({
      botToken: "tok",
      chatId: "12345",
      html: "<b>Bad <tag</b>",
      inlineKeyboard: {
        inline_keyboard: [
          [{ text: "Done", callback_data: "cp:done:x", style: "primary" }],
        ],
      },
      fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || "{}"));
        payloads2.push(body);
        if (payloads2.length <= 2) {
          return new Response("Bad Request: can't parse entities", { status: 400 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });
    expect(plainRes.sent).toBe(true);
    expect(plainRes.mode).toBe("plain_text");
    expect(payloads2[2].parse_mode).toBeUndefined();
    expect(payloads2[2].text).not.toContain("<b>");
  });
});

describe("Graph Seed Script Payload (Phase 3)", () => {
  test("contains all required active threads, recordHumanSignal: false, and idempotent IDs", () => {
    const requiredIds = [
      "iitm-cn",
      "iitm-csd",
      "iitm-bdbn",
      "nandan-kanan-homestay",
      "jlpt-n3",
      "home-fitness",
      "studio-kitchen",
      "electric-guitar",
      "fabric-os",
    ];
    const nodeIds = SEED_NODES.map((n) => n.id);
    expect(new Set(nodeIds).size).toBe(nodeIds.length);
    for (const id of requiredIds) {
      expect(nodeIds).toContain(id);
    }
    const payload = buildSeedPayload();
    expect(payload.nodes.every((n) => n.recordHumanSignal === false)).toBe(true);
    expect(SEED_EDGES.length).toBeGreaterThanOrEqual(5);
    for (const e of SEED_EDGES) {
      expect(nodeIds).toContain(e.source_id);
      expect(nodeIds).toContain(e.target_id);
    }
  });
});
