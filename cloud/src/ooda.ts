import type { GraphNode, SensorReading } from "./graph.js";
import type { CalendarSnapshot } from "./calendar.js";

export type OodaAction =
  | "noop"
  | "state_probe"
  | "nourish_wildcard"
  | "transition_nudge";

export interface OodaInputState {
  now: Date;
  timezone?: string;
  quietHours?: string;
  busyUntil?: string | null;
  lastNudgeAt?: string | null;
  cooldownMinutes?: number;
  extendedDecayCooldownMinutes?: number;
  hoursSinceHumanSignal: number | null;
  freshSensors: SensorReading[];
  starvedNodes: GraphNode[];
  calendarSnapshot?: CalendarSnapshot | null;
}

export interface OodaDecision {
  shouldAct: boolean;
  action: OodaAction;
  reason: string;
  message?: string;
  targetNode?: GraphNode;
  diagnostics: {
    inQuietHours: boolean;
    isBusy: boolean;
    inCalendarEvent?: boolean;
    inCooldown: boolean;
    localTimeHHMM: string;
    hoursSinceHumanSignal: number | null;
    freshSensorCount: number;
  };
}

function parseHHMM(hhmm: string): number {
  const [hStr, mStr] = hhmm.trim().split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

export function getLocalTimeParts(
  now: Date,
  timezone = "Asia/Kolkata"
): { hour: number; minute: number; hhmm: string } {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  const hhmm = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  return { hour, minute, hhmm };
}

export function isWithinQuietHours(
  now: Date,
  quietHours = "23:00-08:00",
  timezone = "Asia/Kolkata"
): { inQuietHours: boolean; localTimeHHMM: string } {
  const { hour, minute, hhmm } = getLocalTimeParts(now, timezone);
  const [startStr, endStr] = quietHours.split("-");
  if (!startStr || !endStr) {
    return { inQuietHours: false, localTimeHHMM: hhmm };
  }

  const currentMinutes = hour * 60 + minute;
  const startMinutes = parseHHMM(startStr);
  const endMinutes = parseHHMM(endStr);

  let inQuiet = false;
  if (startMinutes > endMinutes) {
    // Overnight window, e.g., 23:00 -> 08:00
    inQuiet = currentMinutes >= startMinutes || currentMinutes < endMinutes;
  } else if (startMinutes < endMinutes) {
    inQuiet = currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }

  return { inQuietHours: inQuiet, localTimeHHMM: hhmm };
}

export function evaluateOodaTick(state: OodaInputState): OodaDecision {
  const timezone = state.timezone ?? "Asia/Kolkata";
  const quietHours = state.quietHours ?? "23:00-08:00";
  const baseCooldown = state.cooldownMinutes ?? 90;
  const extendedCooldown = state.extendedDecayCooldownMinutes ?? 360;

  const { inQuietHours, localTimeHHMM } = isWithinQuietHours(
    state.now,
    quietHours,
    timezone
  );

  const busyUntilMs = state.busyUntil ? Date.parse(state.busyUntil) : NaN;
  const isBusy =
    Number.isFinite(busyUntilMs) && state.now.getTime() < busyUntilMs;

  const lastNudgeMs = state.lastNudgeAt ? Date.parse(state.lastNudgeAt) : NaN;
  const minutesSinceLastNudge = Number.isFinite(lastNudgeMs)
    ? (state.now.getTime() - lastNudgeMs) / 60_000
    : Infinity;

  const silenceHours = state.hoursSinceHumanSignal;
  const isDeepSilence = silenceHours !== null && silenceHours >= 24;
  const effectiveCooldown = isDeepSilence ? extendedCooldown : baseCooldown;
  const inCooldown = minutesSinceLastNudge < effectiveCooldown;

  const inCalendarEvent = Boolean(state.calendarSnapshot?.inEventNow);
  const diagnostics = {
    inQuietHours,
    isBusy,
    inCalendarEvent,
    inCooldown,
    localTimeHHMM,
    hoursSinceHumanSignal: silenceHours,
    freshSensorCount: state.freshSensors.length,
  };

  if (inQuietHours) {
    return {
      shouldAct: false,
      action: "noop",
      reason: `Quiet hours active (${quietHours} ${timezone}, local ${localTimeHHMM})`,
      diagnostics,
    };
  }

  if (inCalendarEvent) {
    const summary = state.calendarSnapshot?.currentEventSummary || "Active event";
    return {
      shouldAct: false,
      action: "noop",
      reason: `Calendar event in progress: ${summary}`,
      diagnostics,
    };
  }

  if (isBusy) {
    return {
      shouldAct: false,
      action: "noop",
      reason: `Operator marked busy until ${state.busyUntil}`,
      diagnostics,
    };
  }

  if (inCooldown) {
    return {
      shouldAct: false,
      action: "noop",
      reason: `Interjection budget cooldown (${Math.round(minutesSinceLastNudge)}m < ${effectiveCooldown}m)`,
      diagnostics,
    };
  }

  // Deep silence (>= 24h): reduce frequency (handled via extendedCooldown) and
  // surface 1 nourishing starved/wildcard node with zero guilt.
  if (isDeepSilence) {
    const target = state.starvedNodes[0];
    if (target) {
      const atomHint = target.next_atom ? ` Next tiny atom: ${target.next_atom}` : "";
      return {
        shouldAct: true,
        action: "nourish_wildcard",
        reason: `Silence >= 24h (${silenceHours?.toFixed(1)}h); surfacing 1 nourishing starved node with zero guilt`,
        targetNode: target,
        message: `Gentle spark (no pressure): "${target.title}" has been resting quietly.${atomHint}`,
        diagnostics,
      };
    }
    return {
      shouldAct: true,
      action: "state_probe",
      reason: `Silence >= 24h (${silenceHours?.toFixed(1)}h) with no starved nodes; sending gentle 3s State Probe`,
      message: "3s check-in: Energy [1-5] & current bandwidth? (Reply with a number or 'busy 2h')",
      diagnostics,
    };
  }

  // Moderate silence (>= 6h during active hours): 3-second State Probe
  if (silenceHours !== null && silenceHours >= 6) {
    return {
      shouldAct: true,
      action: "state_probe",
      reason: `Silence >= 6h (${silenceHours.toFixed(1)}h) during active hours; recommending 3-second State Probe`,
      message: "3s State Probe: What's your energy & focus right now? (e.g., '4 deep' or '2 low')",
      diagnostics,
    };
  }

  // Fresh sensor-triggered transition if calendar/biometric window signals readiness
  // Never fire a transition nudge right after an active human interaction (< 1.5h)
  const readySensor = state.freshSensors.find(
    (s) => s.payload?.transitionReady === true
  );
  const notRecentlyActive = silenceHours === null || silenceHours >= 1.5;
  if (readySensor && notRecentlyActive && state.starvedNodes[0]) {
    const target = state.starvedNodes[0];
    return {
      shouldAct: true,
      action: "transition_nudge",
      reason: `Fresh sensor '${readySensor.source}' signaled transition readiness`,
      targetNode: target,
      message: `Clear window detected via ${readySensor.source}. Ready for "${target.title}"?`,
      diagnostics,
    };
  }

  return {
    shouldAct: false,
    action: "noop",
    reason:
      silenceHours === null
        ? "No human signal baseline yet; observing quietly"
        : `Recent human signal (${silenceHours.toFixed(1)}h ago); staying out of the way`,
    diagnostics,
  };
}

/**
 * Optional self-healing cron watchdog invoked by Cloud Brain behind Upstash QStash.
 * Strictly guarded by `enabled` and `vercelUrl`; never replaces QStash.
 */
export async function runOptionalCronWatchdog(params: {
  vercelUrl?: string;
  apiSecret?: string;
  enabled?: boolean;
  dryRun?: boolean;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}): Promise<{ called: boolean; ok: boolean; status?: number; error?: string }> {
  const baseUrl = (params.vercelUrl ?? "").trim().replace(/\/+$/, "");
  if (!params.enabled) {
    return { called: false, ok: true };
  }
  if (!baseUrl) {
    return { called: false, ok: false };
  }

  const fetcher = params.fetcher ?? globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 4000);
  const query = params.dryRun ? "?job=dispatch&dryRun=true" : "?job=dispatch";

  try {
    const headers: Record<string, string> = {};
    if (params.apiSecret?.trim()) {
      headers["Authorization"] = `Bearer ${params.apiSecret.trim()}`;
    }
    const resp = await fetcher(`${baseUrl}/api/cron${query}`, {
      method: "GET",
      headers,
      signal: controller.signal,
    });
    return { called: true, ok: resp.ok, status: resp.status };
  } catch (err) {
    return {
      called: true,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}
