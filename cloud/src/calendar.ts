export interface CalendarEvent {
  uid: string;
  summary: string;
  start: Date;
  end: Date;
  allDay: boolean;
}

export interface CalendarSnapshot {
  available: boolean;
  inEventNow: boolean;
  currentEventSummary: string | null;
  nextEventSummary: string | null;
  nextEventStart: string | null;
  minutesUntilNextEvent: number | null;
  recentlyEndedSummary: string | null;
  minutesSinceLastEventEnd: number | null;
  transitionReady: boolean;
  eventCount: number;
  summaryText: string;
  error?: string;
}

function unfoldIcsLines(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalized.split("\n");
  const unfolded: string[] = [];
  for (const line of lines) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else {
      unfolded.push(line);
    }
  }
  return unfolded;
}

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, " ")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

function getTimezoneOffsetMinutes(date: Date, timeZone: string): number {
  try {
    const dtf = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const parts = dtf.formatToParts(date);
    const map: Record<string, number> = {};
    for (const p of parts) {
      if (p.type !== "literal") map[p.type] = Number(p.value);
    }
    const hour = map.hour === 24 ? 0 : map.hour;
    const asUtc = Date.UTC(
      map.year,
      map.month - 1,
      map.day,
      hour,
      map.minute,
      map.second
    );
    return Math.round((asUtc - date.getTime()) / 60_000);
  } catch {
    return 0;
  }
}

function parseIcsDateValue(
  rawValue: string,
  paramsRaw: string,
  defaultTimezone: string
): { date: Date; allDay: boolean } | null {
  const val = rawValue.trim();
  const isAllDay =
    /VALUE=DATE(?:\b|;|$)/i.test(paramsRaw) || /^\d{8}$/.test(val);

  const tzMatch = paramsRaw.match(/TZID=([^;:]+)/i);
  const tz = tzMatch ? tzMatch[1].trim() : defaultTimezone;

  if (isAllDay && /^\d{8}$/.test(val)) {
    const y = Number(val.slice(0, 4));
    const m = Number(val.slice(4, 6)) - 1;
    const d = Number(val.slice(6, 8));
    const approxUtc = new Date(Date.UTC(y, m, d, 0, 0, 0));
    const offsetMin = getTimezoneOffsetMinutes(approxUtc, tz);
    return {
      date: new Date(approxUtc.getTime() - offsetMin * 60_000),
      allDay: true,
    };
  }

  const dtMatch = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i);
  if (!dtMatch) {
    const fallback = Date.parse(val);
    return Number.isFinite(fallback)
      ? { date: new Date(fallback), allDay: false }
      : null;
  }

  const y = Number(dtMatch[1]);
  const m = Number(dtMatch[2]) - 1;
  const d = Number(dtMatch[3]);
  const hh = Number(dtMatch[4]);
  const mm = Number(dtMatch[5]);
  const ss = Number(dtMatch[6] ?? "0");
  const isUtc = Boolean(dtMatch[7]);

  if (isUtc) {
    return { date: new Date(Date.UTC(y, m, d, hh, mm, ss)), allDay: false };
  }

  const approxUtc = new Date(Date.UTC(y, m, d, hh, mm, ss));
  const offsetMin = getTimezoneOffsetMinutes(approxUtc, tz);
  return {
    date: new Date(approxUtc.getTime() - offsetMin * 60_000),
    allDay: false,
  };
}

export function parseIcsEvents(
  rawIcs: string,
  defaultTimezone = "Asia/Kolkata"
): CalendarEvent[] {
  const lines = unfoldIcsLines(rawIcs);
  const events: CalendarEvent[] = [];
  let inEvent = false;
  let uid = "";
  let summary = "";
  let start: { date: Date; allDay: boolean } | null = null;
  let end: { date: Date; allDay: boolean } | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "BEGIN:VEVENT") {
      inEvent = true;
      uid = "";
      summary = "";
      start = null;
      end = null;
      continue;
    }
    if (trimmed === "END:VEVENT") {
      if (inEvent && start) {
        const endDate =
          end?.date ??
          new Date(start.date.getTime() + (start.allDay ? 86_400_000 : 3_600_000));
        events.push({
          uid: uid || `${start.date.toISOString()}-${summary}`,
          summary: summary || "Scheduled Event",
          start: start.date,
          end: endDate,
          allDay: start.allDay,
        });
      }
      inEvent = false;
      continue;
    }
    if (!inEvent) continue;

    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const keyPart = line.slice(0, colonIdx);
    const valPart = line.slice(colonIdx + 1);
    const semiIdx = keyPart.indexOf(";");
    const propName = (semiIdx === -1 ? keyPart : keyPart.slice(0, semiIdx))
      .trim()
      .toUpperCase();
    const paramsRaw = semiIdx === -1 ? "" : keyPart.slice(semiIdx + 1);

    if (propName === "UID") {
      uid = valPart.trim();
    } else if (propName === "SUMMARY") {
      summary = unescapeIcsText(valPart);
    } else if (propName === "DTSTART") {
      start = parseIcsDateValue(valPart, paramsRaw, defaultTimezone);
    } else if (propName === "DTEND") {
      end = parseIcsDateValue(valPart, paramsRaw, defaultTimezone);
    }
  }

  return events.sort((a, b) => a.start.getTime() - b.start.getTime());
}

export function evaluateCalendarSnapshot(
  events: CalendarEvent[],
  now: Date
): CalendarSnapshot {
  const nowMs = now.getTime();
  const timedEvents = events.filter((e) => !e.allDay);

  const active = timedEvents.find(
    (e) => nowMs >= e.start.getTime() && nowMs < e.end.getTime()
  );

  const upcoming = timedEvents.find((e) => e.start.getTime() > nowMs);
  const minutesUntilNextEvent = upcoming
    ? Math.round((upcoming.start.getTime() - nowMs) / 60_000)
    : null;

  const recentlyEndedCandidates = timedEvents
    .filter((e) => {
      const minutesSinceEnd = (nowMs - e.end.getTime()) / 60_000;
      return minutesSinceEnd >= 0 && minutesSinceEnd <= 20;
    })
    .sort((a, b) => b.end.getTime() - a.end.getTime());
  const recentlyEndedEvent = recentlyEndedCandidates[0] ?? null;
  const minutesSinceLastEventEnd = recentlyEndedEvent
    ? Math.round((nowMs - recentlyEndedEvent.end.getTime()) / 60_000)
    : null;

  if (active) {
    return {
      available: true,
      inEventNow: true,
      currentEventSummary: active.summary,
      nextEventSummary: upcoming?.summary ?? null,
      nextEventStart: upcoming?.start.toISOString() ?? null,
      minutesUntilNextEvent,
      recentlyEndedSummary: recentlyEndedEvent?.summary ?? null,
      minutesSinceLastEventEnd,
      transitionReady: false,
      eventCount: events.length,
      summaryText: `In event: ${active.summary}`,
    };
  }

  const transitionReady =
    Boolean(recentlyEndedEvent) &&
    (minutesUntilNextEvent === null || minutesUntilNextEvent >= 25);

  const summaryText = upcoming
    ? `Clear for ${minutesUntilNextEvent}m (next: ${upcoming.summary})`
    : "Clear calendar window";

  return {
    available: true,
    inEventNow: false,
    currentEventSummary: null,
    nextEventSummary: upcoming?.summary ?? null,
    nextEventStart: upcoming?.start.toISOString() ?? null,
    minutesUntilNextEvent,
    recentlyEndedSummary: recentlyEndedEvent?.summary ?? null,
    minutesSinceLastEventEnd,
    transitionReady,
    eventCount: events.length,
    summaryText,
  };
}

export async function fetchCalendarSnapshot(
  icsUrl: string | undefined,
  options: {
    now?: Date;
    timezone?: string;
    timeoutMs?: number;
    fetcher?: typeof fetch;
  } = {}
): Promise<CalendarSnapshot> {
  if (!icsUrl || !icsUrl.trim()) {
    return {
      available: false,
      inEventNow: false,
      currentEventSummary: null,
      nextEventSummary: null,
      nextEventStart: null,
      minutesUntilNextEvent: null,
      recentlyEndedSummary: null,
      minutesSinceLastEventEnd: null,
      transitionReady: false,
      eventCount: 0,
      summaryText: "Calendar ICS not configured",
    };
  }

  const fetcher = options.fetcher ?? globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 4000);

  try {
    const resp = await fetcher(icsUrl.trim(), { signal: controller.signal });
    if (!resp.ok) {
      return {
        available: false,
        inEventNow: false,
        currentEventSummary: null,
        nextEventSummary: null,
        nextEventStart: null,
        minutesUntilNextEvent: null,
        recentlyEndedSummary: null,
        minutesSinceLastEventEnd: null,
        transitionReady: false,
        eventCount: 0,
        summaryText: "Calendar feed unavailable",
        error: `Calendar HTTP ${resp.status}`,
      };
    }
    const raw = await resp.text();
    const events = parseIcsEvents(raw, options.timezone ?? "Asia/Kolkata");
    return evaluateCalendarSnapshot(events, options.now ?? new Date());
  } catch (err) {
    return {
      available: false,
      inEventNow: false,
      currentEventSummary: null,
      nextEventSummary: null,
      nextEventStart: null,
      minutesUntilNextEvent: null,
      recentlyEndedSummary: null,
      minutesSinceLastEventEnd: null,
      transitionReady: false,
      eventCount: 0,
      summaryText: "Calendar feed unreachable",
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}
