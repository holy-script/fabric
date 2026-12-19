/**
 * Fabric OS — Google Calendar & Time-Blocking Service
 * Manages calendar events, focus sprint scheduling, ambient time tracking,
 * and AppleScript / Google Calendar API v3 synchronization.
 */

import fs from "fs";
import path from "path";
import crypto from "crypto";
import { exec } from "child_process";
import { promisify } from "util";
import { config } from "../config/env.js";

const execAsync = promisify(exec);

export type CalendarEventCategory =
  | "focus"
  | "trade"
  | "study"
  | "break"
  | "sparring"
  | "review";

export interface CalendarEvent {
  id: string;
  title: string;
  description?: string;
  startTime: string; // ISO 8601
  endTime: string;   // ISO 8601
  category: CalendarEventCategory;
  source: "google_calendar" | "macos_calendar" | "local_store";
  syncStatus: "pending" | "synced" | "notion_logged";
  notionPageId?: string;
  metadata?: {
    focusHours?: number;
    fourFDelta?: Record<string, number>;
    tags?: string[];
    sourceModule?: string;
  };
  createdAt: string;
}

export interface TimeBlockRequest {
  title: string;
  durationMinutes: number;
  startTime?: Date | string;
  description?: string;
  category?: CalendarEventCategory;
  tags?: string[];
  syncToNotion?: boolean;
}

export interface TimeTrackRecordRequest {
  title: string;
  durationMinutes: number;
  category?: CalendarEventCategory;
  notes?: string;
  takeaway?: string;
  tags?: string[];
  focusHours?: number;
  syncToNotion?: boolean;
}

function getCalendarStoreFile(): string {
  if (process.env.FABRIC_CALENDAR_FILE) {
    return path.resolve(process.env.FABRIC_CALENDAR_FILE);
  }
  return process.env.VERCEL
    ? path.resolve("/tmp/fabric_calendar_events.json")
    : path.resolve(process.cwd(), "data/calendar_events.json");
}

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

function parseTzOffsetMs(dateUtcGuess: Date, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(dateUtcGuess);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  const hour = map.hour === "24" ? "00" : map.hour;
  const tzAsUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(hour),
    Number(map.minute),
    Number(map.second)
  );
  return tzAsUtc - dateUtcGuess.getTime();
}

function parseIcsDate(rawValue: string, tzid?: string): { date: Date; isAllDay: boolean } | null {
  const val = rawValue.trim();
  const dateOnlyMatch = val.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnlyMatch) {
    const [, y, m, d] = dateOnlyMatch;
    return {
      date: new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), 0, 0, 0)),
      isAllDay: true,
    };
  }

  const dtMatch = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i);
  if (!dtMatch) {
    const parsed = new Date(val);
    return isNaN(parsed.getTime()) ? null : { date: parsed, isAllDay: false };
  }

  const [, y, m, d, hh, mm, ss, zFlag] = dtMatch;
  if (zFlag) {
    return {
      date: new Date(
        Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss))
      ),
      isAllDay: false,
    };
  }

  if (tzid) {
    try {
      const utcGuess = new Date(
        Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss))
      );
      const offset1 = parseTzOffsetMs(utcGuess, tzid);
      const adjusted = new Date(utcGuess.getTime() - offset1);
      const offset2 = parseTzOffsetMs(adjusted, tzid);
      return {
        date: new Date(utcGuess.getTime() - offset2),
        isAllDay: false,
      };
    } catch {
      // Non-IANA TZID fallback to local time
    }
  }

  return {
    date: new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss)),
    isAllDay: false,
  };
}

/**
 * Zero-dependency RFC 5545 ICS parser supporting folded lines, UTC Z, TZID, and all-day dates.
 */
export function parseIcsEvents(
  icsText: string,
  timeMin?: Date,
  timeMax?: Date
): CalendarEvent[] {
  if (!icsText || !icsText.includes("BEGIN:VEVENT")) return [];

  const unfolded = icsText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n[ \t]/g, "");

  const lines = unfolded.split("\n");
  const events: CalendarEvent[] = [];
  let inEvent = false;
  let current: Record<string, { value: string; params: Record<string, string> }> = {};

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      current = {};
      continue;
    }

    if (line === "END:VEVENT") {
      inEvent = false;
      const startProp = current["DTSTART"];
      if (startProp) {
        const parsedStart = parseIcsDate(startProp.value, startProp.params["TZID"]);
        if (parsedStart) {
          const endProp = current["DTEND"];
          const parsedEnd = endProp
            ? parseIcsDate(endProp.value, endProp.params["TZID"])
            : null;
          const startDate = parsedStart.date;
          const endDate = parsedEnd
            ? parsedEnd.date
            : new Date(
                startDate.getTime() + (parsedStart.isAllDay ? 24 * 3_600_000 : 3_600_000)
              );

          const inRange =
            (!timeMin || endDate.getTime() >= timeMin.getTime()) &&
            (!timeMax || startDate.getTime() <= timeMax.getTime());

          if (inRange) {
            const title = current["SUMMARY"]
              ? unescapeIcsText(current["SUMMARY"].value)
              : "(Untitled Event)";
            const description = current["DESCRIPTION"]
              ? unescapeIcsText(current["DESCRIPTION"].value)
              : undefined;
            const uid = current["UID"]?.value?.trim() || `ics_${startDate.getTime()}_${title.slice(0, 16)}`;

            events.push({
              id: uid,
              title,
              description,
              startTime: startDate.toISOString(),
              endTime: endDate.toISOString(),
              category: "focus",
              source: "google_calendar",
              syncStatus: "synced",
              createdAt: startDate.toISOString(),
            });
          }
        }
      }
      current = {};
      continue;
    }

    if (!inEvent || !line) continue;
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;

    const propHead = line.slice(0, colonIdx);
    const propVal = line.slice(colonIdx + 1);
    const [propNameRaw, ...paramParts] = propHead.split(";");
    const propName = propNameRaw.toUpperCase().trim();
    const params: Record<string, string> = {};
    for (const part of paramParts) {
      const eqIdx = part.indexOf("=");
      if (eqIdx > 0) {
        const k = part.slice(0, eqIdx).toUpperCase().trim();
        const v = part.slice(eqIdx + 1).trim().replace(/^"|"$/g, "");
        params[k] = v;
      }
    }
    current[propName] = { value: propVal, params };
  }

  return events;
}

function ensureDirectoryExists(filePath: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export class FabricCalendarService {
  private events: CalendarEvent[] = [];
  private customStoreFile?: string;

  constructor(storeFile?: string) {
    this.customStoreFile = storeFile;
    this.loadEvents();
  }

  private getStoreFile(): string {
    return this.customStoreFile || getCalendarStoreFile();
  }

  private loadEvents(): void {
    try {
      const storeFile = this.getStoreFile();
      if (fs.existsSync(storeFile)) {
        const raw = fs.readFileSync(storeFile, "utf-8");
        this.events = JSON.parse(raw);
      } else {
        this.events = [];
      }
    } catch {
      this.events = [];
    }
  }

  private persistEvents(): void {
    const storeFile = this.getStoreFile();
    ensureDirectoryExists(storeFile);
    fs.writeFileSync(storeFile, JSON.stringify(this.events, null, 2), "utf-8");
  }

  /**
   * Schedules a time block on the user's calendar (macOS AppleScript / Google Calendar API / local store).
   */
  public async blockTime(request: TimeBlockRequest): Promise<CalendarEvent> {
    const start = request.startTime ? new Date(request.startTime) : new Date();
    const end = new Date(start.getTime() + request.durationMinutes * 60 * 1000);
    const category = request.category || "focus";
    const eventId = `cal_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

    let source: CalendarEvent["source"] = "local_store";

    // 1. Attempt AppleScript insertion if running on macOS (and not in unit tests)
    if (process.platform === "darwin" && process.env.NODE_ENV !== "test") {
      try {
        await this.insertAppleScriptEvent(request.title, start, end, request.description);
        source = "macos_calendar";
      } catch (err) {
        // Fall back gracefully to local store if AppleScript Calendar permissions are not granted
      }
    }

    // 2. Attempt Google Calendar REST API insertion if credentials are configured
    const gcalToken = process.env.GOOGLE_CALENDAR_TOKEN || process.env.GOOGLE_CALENDAR_API_KEY;
    const gcalId = process.env.GOOGLE_CALENDAR_ID || "primary";
    if (gcalToken) {
      try {
        await this.insertGoogleCalendarEvent(gcalToken, gcalId, {
          title: request.title,
          start,
          end,
          description: request.description,
        });
        source = "google_calendar";
      } catch (err) {
        // Fall back to macos_calendar or local_store
      }
    }

    const event: CalendarEvent = {
      id: eventId,
      title: request.title,
      description: request.description,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      category,
      source,
      syncStatus: "pending",
      metadata: {
        focusHours: request.durationMinutes / 60,
        tags: request.tags || ["focus-block", category],
      },
      createdAt: new Date().toISOString(),
    };

    this.events.unshift(event);
    this.persistEvents();

    return event;
  }

  /**
   * Tracks and logs completed time (e.g. from /spark sprint, trade settlement, or ambient work).
   */
  public async trackTime(request: TimeTrackRecordRequest): Promise<CalendarEvent> {
    const end = new Date();
    const start = new Date(end.getTime() - request.durationMinutes * 60 * 1000);
    const eventId = `trk_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const category = request.category || "focus";

    const event: CalendarEvent = {
      id: eventId,
      title: `[Completed] ${request.title}`,
      description: request.notes || request.takeaway,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      category,
      source: "local_store",
      syncStatus: "pending",
      metadata: {
        focusHours: request.focusHours ?? request.durationMinutes / 60,
        tags: request.tags || ["time-tracked", category],
      },
      createdAt: new Date().toISOString(),
    };

    this.events.unshift(event);
    this.persistEvents();

    return event;
  }

  /**
   * Lists scheduled and tracked calendar events within an optional time range.
   */
  public listEvents(options: {
    timeMin?: Date | string;
    timeMax?: Date | string;
    category?: CalendarEventCategory;
    limit?: number;
  } = {}): CalendarEvent[] {
    if (!this.customStoreFile && process.env.FABRIC_CALENDAR_FILE) {
      this.loadEvents();
    }
    let result = [...this.events];

    if (options.timeMin) {
      const minIso = new Date(options.timeMin).toISOString();
      result = result.filter((e) => e.endTime >= minIso || e.startTime >= minIso);
    }

    if (options.timeMax) {
      const maxIso = new Date(options.timeMax).toISOString();
      result = result.filter((e) => e.startTime <= maxIso);
    }

    if (options.category) {
      result = result.filter((e) => e.category === options.category);
    }

    if (options.limit && options.limit > 0) {
      result = result.slice(0, options.limit);
    }

    return result;
  }

  /**
   * Fetches live external events (ICS feed or Google Calendar API v3) and merges
   * them with local Fabric calendar blocks, deduplicating by (title, startTime).
   */
  public async fetchLiveEvents(options: {
    timeMin?: Date | string;
    timeMax?: Date | string;
    limit?: number;
    icsUrl?: string;
    fetcher?: typeof fetch;
  } = {}): Promise<CalendarEvent[]> {
    const now = new Date();
    const minDate = options.timeMin ? new Date(options.timeMin) : new Date(now.getTime() - 60 * 60 * 1000);
    const maxDate = options.timeMax ? new Date(options.timeMax) : new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const limit = options.limit && options.limit > 0 ? options.limit : 20;
    const fetcher = options.fetcher || globalThis.fetch;

    const externalEvents: CalendarEvent[] = [];
    const icsUrl = (
      options.icsUrl ||
      config.googleCalendarIcsUrl ||
      process.env.GOOGLE_CALENDAR_ICS_URL ||
      ""
    ).trim();

    if (icsUrl && fetcher) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3000);
        try {
          const resp = await fetcher(icsUrl, { signal: controller.signal });
          if (resp.ok) {
            const text = await resp.text();
            externalEvents.push(...parseIcsEvents(text, minDate, maxDate));
          }
        } finally {
          clearTimeout(timer);
        }
      } catch {
        // Graceful non-blocking fallback to local events
      }
    } else {
      const gcalToken = process.env.GOOGLE_CALENDAR_TOKEN || process.env.GOOGLE_CALENDAR_API_KEY;
      const gcalId = process.env.GOOGLE_CALENDAR_ID || "primary";
      if (gcalToken && fetcher) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3000);
          try {
            const params = new URLSearchParams({
              singleEvents: "true",
              orderBy: "startTime",
              timeMin: minDate.toISOString(),
              timeMax: maxDate.toISOString(),
              maxResults: String(Math.min(limit, 50)),
            });
            const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(gcalId)}/events?${params.toString()}`;
            const resp = await fetcher(url, {
              headers: { Authorization: `Bearer ${gcalToken}` },
              signal: controller.signal,
            });
            if (resp.ok) {
              const data = (await resp.json()) as any;
              for (const item of data?.items || []) {
                const startRaw = item?.start?.dateTime || item?.start?.date;
                const endRaw = item?.end?.dateTime || item?.end?.date;
                if (!startRaw) continue;
                const sDate = new Date(startRaw);
                const eDate = endRaw ? new Date(endRaw) : new Date(sDate.getTime() + 3_600_000);
                externalEvents.push({
                  id: item.id || `gcal_${sDate.getTime()}`,
                  title: item.summary || "(Untitled Event)",
                  description: item.description,
                  startTime: sDate.toISOString(),
                  endTime: eDate.toISOString(),
                  category: "focus",
                  source: "google_calendar",
                  syncStatus: "synced",
                  createdAt: sDate.toISOString(),
                });
              }
            }
          } finally {
            clearTimeout(timer);
          }
        } catch {
          // Graceful non-blocking fallback
        }
      }
    }

    const localEvents = this.listEvents({ timeMin: minDate, timeMax: maxDate });
    const merged = [...externalEvents, ...localEvents];
    const seen = new Set<string>();
    const deduped: CalendarEvent[] = [];

    for (const ev of merged) {
      const key = `${ev.title.trim().toLowerCase()}::${new Date(ev.startTime).toISOString()}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(ev);
      }
    }

    deduped.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
    return deduped.slice(0, limit);
  }

  /**
   * Updates an event's sync status (e.g. after syncing to Notion).
   */
  public updateSyncStatus(eventId: string, status: CalendarEvent["syncStatus"], notionPageId?: string): boolean {
    const event = this.events.find((e) => e.id === eventId);
    if (!event) return false;

    event.syncStatus = status;
    if (notionPageId) {
      event.notionPageId = notionPageId;
    }
    this.persistEvents();
    return true;
  }

  /**
   * macOS AppleScript Calendar insertion.
   */
  private async insertAppleScriptEvent(
    title: string,
    start: Date,
    end: Date,
    notes?: string
  ): Promise<void> {
    const cleanTitle = title.replace(/"/g, '\\"');
    const cleanNotes = (notes || "").replace(/"/g, '\\"');

    // AppleScript date format: month/day/year hours:minutes:seconds AM/PM
    const formatAppleDate = (d: Date) => {
      const m = d.getMonth() + 1;
      const day = d.getDate();
      const y = d.getFullYear();
      let h = d.getHours();
      const min = d.getMinutes().toString().padStart(2, "0");
      const sec = d.getSeconds().toString().padStart(2, "0");
      const ampm = h >= 12 ? "PM" : "AM";
      h = h % 12 || 12;
      return `${m}/${day}/${y} ${h}:${min}:${sec} ${ampm}`;
    };

    const startDateStr = formatAppleDate(start);
    const endDateStr = formatAppleDate(end);

    const script = `
      tell application "Calendar"
        set targetCal to first calendar
        tell targetCal
          make new event at end with properties {summary:"${cleanTitle}", start date:date "${startDateStr}", end date:date "${endDateStr}", description:"${cleanNotes}"}
        end tell
      end tell
    `;

    await execAsync(`osascript -e '${script.replace(/'/g, "'\\''")}'`, { timeout: 4000 });
  }

  /**
   * Google Calendar v3 REST API event insertion.
   */
  private async insertGoogleCalendarEvent(
    token: string,
    calendarId: string,
    params: { title: string; start: Date; end: Date; description?: string }
  ): Promise<any> {
    const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        summary: params.title,
        description: params.description,
        start: { dateTime: params.start.toISOString() },
        end: { dateTime: params.end.toISOString() },
      }),
    });

    if (!res.ok) {
      throw new Error(`Google Calendar API responded with status ${res.status}`);
    }

    return await res.json();
  }
}

export const defaultCalendarService = new FabricCalendarService();
