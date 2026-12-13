/**
 * Fabric OS — Zero-Dependency Cron Expression & Reminder Time Parser
 *
 * Supports standard 5-field cron expressions (`minute hour dayOfMonth month dayOfWeek`),
 * common macros (`@daily`, `@hourly`, `@weekdays`, `@weekly`, `@monthly`, `@yearly`),
 * IANA timezone conversions via `Intl.DateTimeFormat`, and human-friendly relative
 * reminder timestamps (`+30m`, `in 2 hours`, `today 18:30`, `tomorrow 09:00`, ISO 8601).
 */

export const DEFAULT_CRON_TIMEZONE = process.env.TIMEZONE || "Asia/Kolkata";

const CRON_MACROS: Record<string, string> = {
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *",
  "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
  "@weekdays": "0 9 * * 1-5",
  "@weekends": "0 10 * * 0,6",
};

const MONTH_ALIASES: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const WEEKDAY_ALIASES: Record<string, number> = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
};

export interface ParsedCronExpression {
  raw: string;
  normalized: string;
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
  dayOfMonthWildcard: boolean;
  dayOfWeekWildcard: boolean;
}

export interface LocalDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Sun ... 6 = Sat
}

/**
 * Validates that an IANA timezone string is accepted by the JS runtime.
 */
export function validateTimezone(timezone: string): string {
  const tz = (timezone || DEFAULT_CRON_TIMEZONE).trim() || DEFAULT_CRON_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return tz;
  } catch {
    throw new Error(`Invalid IANA timezone: '${timezone}'. Example valid values: 'Asia/Kolkata', 'UTC', 'America/New_York'.`);
  }
}

/**
 * Extracts local calendar/clock parts in an arbitrary IANA timezone.
 */
export function getLocalDateTimeParts(date: Date, timezone: string = DEFAULT_CRON_TIMEZONE): LocalDateTimeParts {
  const tz = validateTimezone(timezone);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);
  const getNum = (type: string) => {
    const val = parts.find((p) => p.type === type)?.value;
    return val ? parseInt(val, 10) : 0;
  };
  const weekdayStr = (parts.find((p) => p.type === "weekday")?.value || "sun").toLowerCase().slice(0, 3);
  const rawHour = getNum("hour");

  return {
    year: getNum("year"),
    month: getNum("month"),
    day: getNum("day"),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: getNum("minute"),
    second: getNum("second"),
    weekday: WEEKDAY_ALIASES[weekdayStr] ?? 0,
  };
}

/**
 * Converts a wall-clock date/time in an IANA timezone into an exact UTC Date.
 */
export function zonedDateTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string = DEFAULT_CRON_TIMEZONE
): Date {
  const tz = validateTimezone(timezone);
  const desiredWallMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  let candidateUtcMs = desiredWallMs;
  for (let i = 0; i < 3; i++) {
    const shown = getLocalDateTimeParts(new Date(candidateUtcMs), tz);
    const shownWallMs = Date.UTC(shown.year, shown.month - 1, shown.day, shown.hour, shown.minute, 0, 0);
    const diff = shownWallMs - desiredWallMs;
    if (diff === 0) {
      return new Date(candidateUtcMs);
    }
    candidateUtcMs -= diff;
  }

  return new Date(candidateUtcMs);
}

/**
 * Parses a single cron field into a set of valid integer values.
 */
function parseCronField(
  field: string,
  min: number,
  max: number,
  options: { aliases?: Record<string, number>; mapSevenToZero?: boolean; fieldName: string }
): { values: Set<number>; isWildcard: boolean } {
  const trimmed = field.trim().toLowerCase();
  if (!trimmed) {
    throw new Error(`Empty cron field for ${options.fieldName}`);
  }

  const values = new Set<number>();
  const isWildcard = trimmed === "*";

  const resolveAtom = (token: string): number => {
    if (options.aliases && options.aliases[token] !== undefined) {
      return options.aliases[token];
    }
    if (!/^\d+$/.test(token)) {
      throw new Error(`Invalid token '${token}' in cron ${options.fieldName} field '${field}'`);
    }
    let num = parseInt(token, 10);
    if (options.mapSevenToZero && num === 7) {
      num = 0;
    }
    if (num < min || num > max) {
      throw new Error(
        `Value ${num} out of bounds [${min}-${max}] in cron ${options.fieldName} field '${field}'`
      );
    }
    return num;
  };

  const parts = trimmed.split(",");
  for (const part of parts) {
    if (!part) {
      throw new Error(`Invalid empty list segment in cron ${options.fieldName} field '${field}'`);
    }

    const slashParts = part.split("/");
    if (slashParts.length > 2) {
      throw new Error(`Invalid step syntax '${part}' in cron ${options.fieldName}`);
    }

    const [rangeExpr, stepStr] = slashParts;
    let step = 1;
    if (stepStr !== undefined) {
      if (!/^\d+$/.test(stepStr)) {
        throw new Error(`Invalid step '${stepStr}' in cron ${options.fieldName}`);
      }
      step = parseInt(stepStr, 10);
      if (step <= 0) {
        throw new Error(`Step must be > 0 in cron ${options.fieldName}`);
      }
    }

    if (rangeExpr === "*") {
      const effectiveMax = options.mapSevenToZero ? 6 : max;
      for (let v = min; v <= effectiveMax; v += step) {
        values.add(v);
      }
      continue;
    }

    if (rangeExpr.includes("-")) {
      const dashParts = rangeExpr.split("-");
      if (dashParts.length !== 2) {
        throw new Error(`Invalid range '${rangeExpr}' in cron ${options.fieldName}`);
      }
      let start = resolveAtom(dashParts[0]);
      let end = resolveAtom(dashParts[1]);
      if (options.mapSevenToZero && dashParts[1] === "7" && end === 0) {
        // Handle e.g. 1-7 -> Mon..Sun (1..6, 0)
        for (let v = start; v <= 6; v += step) {
          values.add(v);
        }
        if ((7 - start) % step === 0) {
          values.add(0);
        }
        continue;
      }
      if (start > end) {
        throw new Error(`Invalid range '${rangeExpr}' (start > end) in cron ${options.fieldName}`);
      }
      for (let v = start; v <= end; v += step) {
        values.add(v);
      }
      continue;
    }

    const single = resolveAtom(rangeExpr);
    if (stepStr !== undefined) {
      const effectiveMax = options.mapSevenToZero ? 6 : max;
      for (let v = single; v <= effectiveMax; v += step) {
        values.add(v);
      }
    } else {
      values.add(single);
    }
  }

  return { values, isWildcard };
}

/**
 * Parses and validates a 5-field cron expression or macro (`@daily`, `@weekdays`, etc.).
 */
export function parseCronExpression(expr: string): ParsedCronExpression {
  const raw = (expr || "").trim();
  if (!raw) {
    throw new Error("Cron schedule expression cannot be empty.");
  }

  const macroExpanded = CRON_MACROS[raw.toLowerCase()] || raw;
  const fields = macroExpanded.split(/\s+/);
  if (fields.length !== 5) {
    throw new Error(
      `Invalid cron expression '${expr}'. Expected 5 fields (minute hour dayOfMonth month dayOfWeek) or a macro (@daily, @hourly, @weekdays, @weekly).`
    );
  }

  const [minField, hourField, domField, monthField, dowField] = fields;

  const minutes = parseCronField(minField, 0, 59, { fieldName: "minute" });
  const hours = parseCronField(hourField, 0, 23, { fieldName: "hour" });
  const dom = parseCronField(domField, 1, 31, { fieldName: "dayOfMonth" });
  const months = parseCronField(monthField, 1, 12, { aliases: MONTH_ALIASES, fieldName: "month" });
  const dow = parseCronField(dowField, 0, 7, {
    aliases: WEEKDAY_ALIASES,
    mapSevenToZero: true,
    fieldName: "dayOfWeek",
  });

  return {
    raw,
    normalized: fields.join(" "),
    minutes: minutes.values,
    hours: hours.values,
    daysOfMonth: dom.values,
    months: months.values,
    daysOfWeek: dow.values,
    dayOfMonthWildcard: dom.isWildcard,
    dayOfWeekWildcard: dow.isWildcard,
  };
}

/**
 * Validates a cron expression and returns its normalized 5-field form.
 */
export function validateCronExpression(expr: string): string {
  return parseCronExpression(expr).normalized;
}

/**
 * Checks if a given calendar date matches the day-of-month, month, and day-of-week constraints.
 * Implements standard POSIX cron OR semantics when both DOM and DOW are restricted.
 */
function matchesCalendarDay(
  parsed: ParsedCronExpression,
  month: number,
  day: number,
  weekday: number
): boolean {
  if (!parsed.months.has(month)) return false;
  if (parsed.dayOfMonthWildcard && parsed.dayOfWeekWildcard) return true;
  if (parsed.dayOfMonthWildcard) return parsed.daysOfWeek.has(weekday);
  if (parsed.dayOfWeekWildcard) return parsed.daysOfMonth.has(day);
  return parsed.daysOfMonth.has(day) || parsed.daysOfWeek.has(weekday);
}

/**
 * Computes the next UTC Date matching a 5-field cron expression in the specified IANA timezone.
 */
export function computeNextCronRun(
  schedule: string,
  timezone: string = DEFAULT_CRON_TIMEZONE,
  fromDate: Date = new Date(),
  options: { inclusive?: boolean } = {}
): Date {
  const tz = validateTimezone(timezone);
  const parsed = parseCronExpression(schedule);

  const fromMs = fromDate.getTime();
  // Move to the start boundary: either exact floored minute if inclusive and second===0, else next minute
  const fromSec = fromDate.getUTCSeconds();
  const fromMilli = fromDate.getUTCMilliseconds();
  let startMs = fromMs - (fromSec * 1000 + fromMilli);
  if (!options.inclusive || fromSec > 0 || fromMilli > 0) {
    startMs += 60_000;
  }

  const startLocal = getLocalDateTimeParts(new Date(startMs), tz);
  const sortedHours = Array.from(parsed.hours).sort((a, b) => a - b);
  const sortedMinutes = Array.from(parsed.minutes).sort((a, b) => a - b);

  // Search up to 4 years (1466 days) to cover leap-day schedules cleanly
  for (let dayOffset = 0; dayOffset <= 1466; dayOffset++) {
    const cal = new Date(Date.UTC(startLocal.year, startLocal.month - 1, startLocal.day + dayOffset, 12, 0, 0));
    const y = cal.getUTCFullYear();
    const m = cal.getUTCMonth() + 1;
    const d = cal.getUTCDate();
    const weekday = cal.getUTCDay();

    if (!matchesCalendarDay(parsed, m, d, weekday)) {
      continue;
    }

    const minHour = dayOffset === 0 ? startLocal.hour : 0;
    for (const h of sortedHours) {
      if (h < minHour) continue;
      const minMinute = dayOffset === 0 && h === startLocal.hour ? startLocal.minute : 0;

      for (const min of sortedMinutes) {
        if (min < minMinute) continue;

        const candidateUtc = zonedDateTimeToUtc(y, m, d, h, min, tz);
        // Verify roundtrip to skip nonexistent DST spring-forward wall-clock minutes
        const verifyLocal = getLocalDateTimeParts(candidateUtc, tz);
        if (
          verifyLocal.year === y &&
          verifyLocal.month === m &&
          verifyLocal.day === d &&
          verifyLocal.hour === h &&
          verifyLocal.minute === min &&
          candidateUtc.getTime() >= startMs
        ) {
          return candidateUtc;
        }
      }
    }
  }

  throw new Error(`Could not find next occurrence within 4 years for cron '${schedule}'`);
}

/**
 * Formats a Date into an idempotent minute-level slot key in the job's timezone (`YYYY-MM-DDTHH:mm`).
 */
export function getScheduleSlotKey(date: Date, timezone: string = DEFAULT_CRON_TIMEZONE): string {
  const parts = getLocalDateTimeParts(date, timezone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`;
}

/**
 * Formats a UTC Date or ISO string into a readable local date/time string for the given timezone.
 */
export function formatLocalDateTime(
  dateOrIso: Date | string | null | undefined,
  timezone: string = DEFAULT_CRON_TIMEZONE
): string {
  if (!dateOrIso) return "None scheduled";
  const d = typeof dateOrIso === "string" ? new Date(dateOrIso) : dateOrIso;
  if (Number.isNaN(d.getTime())) return "Invalid date";
  const tz = validateTimezone(timezone);
  return (
    d.toLocaleString("en-IN", {
      timeZone: tz,
      weekday: "short",
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }) + ` (${tz})`
  );
}

/**
 * Parses a time-of-day string like "18:30", "6:30pm", "9am".
 */
function parseClockTime(raw: string): { hour: number; minute: number } | null {
  const m = raw.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return null;
  let hour = parseInt(m[1], 10);
  const minute = m[2] ? parseInt(m[2], 10) : 0;
  const meridiem = m[3]?.toLowerCase();

  if (minute < 0 || minute > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === "pm" && hour !== 12) hour += 12;
    if (meridiem === "am" && hour === 12) hour = 0;
  } else if (hour < 0 || hour > 23) {
    return null;
  }

  return { hour, minute };
}

/**
 * Parses one-shot reminder timestamps from ISO 8601, relative offsets (`+30m`, `in 2 hours`),
 * or local time expressions (`today 18:30`, `tomorrow 9am`, `18:30`).
 */
export function parseRunAtInput(
  input: string,
  timezone: string = DEFAULT_CRON_TIMEZONE,
  now: Date = new Date()
): Date {
  const tz = validateTimezone(timezone);
  const raw = (input || "").trim();
  if (!raw) {
    throw new Error("Reminder timestamp ('runAt') cannot be empty.");
  }

  // 1. Relative offset: "+30m", "30m", "in 2 hours", "in 1.5h", "+1d", "45s"
  const relMatch = raw.match(
    /^(?:in\s+|\+)?(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)$/i
  );
  if (relMatch) {
    const amount = parseFloat(relMatch[1]);
    const unit = relMatch[2].toLowerCase();
    let ms = 0;
    if (unit.startsWith("s")) ms = amount * 1000;
    else if (unit.startsWith("m")) ms = amount * 60_000;
    else if (unit.startsWith("h")) ms = amount * 3_600_000;
    else if (unit.startsWith("d")) ms = amount * 86_400_000;
    return new Date(now.getTime() + Math.round(ms));
  }

  // 2. "today <time>" or "tomorrow <time>"
  const relDayMatch = raw.match(/^(today|tomorrow)\s+(?:at\s+)?(.+)$/i);
  if (relDayMatch) {
    const dayOffset = relDayMatch[1].toLowerCase() === "tomorrow" ? 1 : 0;
    const clock = parseClockTime(relDayMatch[2]);
    if (clock) {
      const localNow = getLocalDateTimeParts(now, tz);
      const targetCal = new Date(Date.UTC(localNow.year, localNow.month - 1, localNow.day + dayOffset, 12, 0, 0));
      return zonedDateTimeToUtc(
        targetCal.getUTCFullYear(),
        targetCal.getUTCMonth() + 1,
        targetCal.getUTCDate(),
        clock.hour,
        clock.minute,
        tz
      );
    }
  }

  // 3. Bare time of day: "18:30" or "6:30 pm" (schedules today if upcoming, else tomorrow)
  const bareClock = parseClockTime(raw);
  if (bareClock) {
    const localNow = getLocalDateTimeParts(now, tz);
    let candidate = zonedDateTimeToUtc(localNow.year, localNow.month, localNow.day, bareClock.hour, bareClock.minute, tz);
    if (candidate.getTime() <= now.getTime()) {
      const tomorrowCal = new Date(Date.UTC(localNow.year, localNow.month - 1, localNow.day + 1, 12, 0, 0));
      candidate = zonedDateTimeToUtc(
        tomorrowCal.getUTCFullYear(),
        tomorrowCal.getUTCMonth() + 1,
        tomorrowCal.getUTCDate(),
        bareClock.hour,
        bareClock.minute,
        tz
      );
    }
    return candidate;
  }

  // 4. Naive YYYY-MM-DD[T ]HH:mm[:ss] without explicit offset -> interpret in job timezone
  const naiveMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (naiveMatch) {
    const [, y, m, d, hh, mm, ss] = naiveMatch;
    const utc = zonedDateTimeToUtc(
      parseInt(y, 10),
      parseInt(m, 10),
      parseInt(d, 10),
      parseInt(hh, 10),
      parseInt(mm, 10),
      tz
    );
    if (ss) {
      utc.setUTCSeconds(parseInt(ss, 10));
    }
    return utc;
  }

  // 5. Standard ISO / RFC 2822 timestamp with explicit offset or Z
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed;
  }

  throw new Error(
    `Could not parse reminder time '${input}'. Try ISO 8601 ('2026-12-11T18:30:00+05:30'), local time ('today 18:30', 'tomorrow 9am'), or relative offset ('+30m', 'in 2 hours').`
  );
}
