/**
 * Fabric OS — Pluggable Sensor Bus & Freshness-Gated Telemetry Readers
 *
 * Provides uniform, freshness-aware SensorReading<T> adapters across:
 * - FOCI BLE respiration/focus pod (Firestore first, local disk fallback off-Vercel)
 * - Wearables / HealthKit / Whoop biometrics (18h freshness gate)
 * - Live Google Calendar / ICS + local time blocks (15m freshness gate)
 * - Core 4F Telemetry, active /spark session, trades, and lastHumanSignalAt
 */

import {
  getActiveSession,
  getRecentTrades,
  getUserState,
  userStatesCollection,
} from "../db/firestore.js";
import { getLatestFociDiskTelemetry } from "../integrations/foci/bridge.js";
import { getLatestBiometrics, type BiometricSnapshot } from "./wearables.js";
import { defaultCalendarService, type CalendarEvent } from "./calendar.js";

export interface SensorReading<T = any> {
  source: "calendar" | "foci" | "wearables" | "telemetry" | string;
  available: boolean;
  updatedAt: string | null;
  staleAfterMinutes: number;
  ageMinutes: number | null;
  payload: T | null;
}

async function withFastTimeout<T>(promise: Promise<T>, ms: number = 1500): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Sensor timeout after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function toValidDate(val: any): Date | null {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val?.toDate === "function") {
    const d = val.toDate();
    return d instanceof Date && !isNaN(d.getTime()) ? d : null;
  }
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
}

function computeAgeMinutes(updatedAt: Date | null, now: Date): number | null {
  if (!updatedAt) return null;
  return Math.max(0, Math.round(((now.getTime() - updatedAt.getTime()) / 60000) * 10) / 10);
}

/**
 * Reads FOCI BLE telemetry with strict worn & 30-minute freshness gating.
 */
export async function readFociSensor(
  userId: string,
  options: {
    staleAfterMinutes?: number;
    now?: Date;
    firestoreData?: any;
    diskTelemetry?: any;
  } = {}
): Promise<SensorReading<any>> {
  const staleAfterMinutes = options.staleAfterMinutes ?? 30;
  const now = options.now || new Date();

  let fociData: any = null;
  let fallbackTimestamp: any = null;

  if (options.firestoreData !== undefined) {
    fociData = options.firestoreData?.foci ?? options.firestoreData;
    fallbackTimestamp = options.firestoreData?.lastFociSync ?? options.firestoreData?.updatedAt;
  } else {
    try {
      const doc = await withFastTimeout(userStatesCollection.doc(userId).get(), 1500);
      if (doc.exists) {
        const docData = doc.data();
        if (docData?.foci) {
          fociData = docData.foci;
          fallbackTimestamp = docData.lastFociSync ?? docData.updatedAt;
        }
      }
    } catch {
      // Fall back below if off-Vercel
    }
  }

  if (!fociData) {
    if (options.diskTelemetry !== undefined) {
      fociData = options.diskTelemetry;
    } else if (!process.env.VERCEL) {
      fociData = getLatestFociDiskTelemetry();
    }
  }

  if (!fociData || typeof fociData !== "object") {
    return {
      source: "foci",
      available: false,
      updatedAt: null,
      staleAfterMinutes,
      ageMinutes: null,
      payload: null,
    };
  }

  const ts =
    toValidDate(fociData.timestamp) ||
    toValidDate(fociData.updatedAt) ||
    toValidDate(fociData.lastSeen) ||
    toValidDate(fallbackTimestamp);

  const ageMinutes = computeAgeMinutes(ts, now);
  const notWorn =
    fociData.isWorn === false ||
    String(fociData.mentalState || "").toLowerCase() === "not_worn";
  const isFresh = ageMinutes !== null && ageMinutes <= staleAfterMinutes;

  return {
    source: "foci",
    available: !notWorn && isFresh,
    updatedAt: ts ? ts.toISOString() : null,
    staleAfterMinutes,
    ageMinutes,
    payload: fociData,
  };
}

/**
 * Reads wearable biometrics (Apple Health / Whoop / Oura) with an 18-hour freshness gate.
 */
export async function readWearablesSensor(
  userId: string,
  options: {
    staleAfterMinutes?: number;
    now?: Date;
    snapshot?: BiometricSnapshot | null;
  } = {}
): Promise<SensorReading<BiometricSnapshot>> {
  const staleAfterMinutes = options.staleAfterMinutes ?? 18 * 60;
  const now = options.now || new Date();

  let snapshot: BiometricSnapshot | null = null;
  if (options.snapshot !== undefined) {
    snapshot = options.snapshot;
  } else {
    try {
      snapshot = await withFastTimeout(getLatestBiometrics(userId), 1500);
    } catch {
      snapshot = null;
    }
  }

  if (!snapshot) {
    return {
      source: "wearables",
      available: false,
      updatedAt: null,
      staleAfterMinutes,
      ageMinutes: null,
      payload: null,
    };
  }

  const ts = toValidDate(snapshot.timestamp);
  const ageMinutes = computeAgeMinutes(ts, now);
  const isFresh = ageMinutes !== null && ageMinutes <= staleAfterMinutes;

  return {
    source: "wearables",
    available: isFresh,
    updatedAt: ts ? ts.toISOString() : null,
    staleAfterMinutes,
    ageMinutes,
    payload: snapshot,
  };
}

/**
 * Reads upcoming and active calendar blocks for [now - 1h, now + 24h].
 */
export async function readCalendarSensor(
  options: {
    timeMin?: Date | string;
    timeMax?: Date | string;
    limit?: number;
    staleAfterMinutes?: number;
    now?: Date;
    icsUrl?: string;
    fetcher?: typeof fetch;
  } = {}
): Promise<SensorReading<CalendarEvent[]>> {
  const staleAfterMinutes = options.staleAfterMinutes ?? 15;
  const now = options.now || new Date();
  const timeMin = options.timeMin ?? new Date(now.getTime() - 60 * 60 * 1000);
  const timeMax = options.timeMax ?? new Date(now.getTime() + 24 * 60 * 60 * 1000);

  try {
    const events = await defaultCalendarService.fetchLiveEvents({
      timeMin,
      timeMax,
      limit: options.limit ?? 12,
      icsUrl: options.icsUrl,
      fetcher: options.fetcher,
    });
    return {
      source: "calendar",
      available: true,
      updatedAt: now.toISOString(),
      staleAfterMinutes,
      ageMinutes: 0,
      payload: events,
    };
  } catch {
    return {
      source: "calendar",
      available: false,
      updatedAt: null,
      staleAfterMinutes,
      ageMinutes: null,
      payload: null,
    };
  }
}

export interface TelemetrySensorPayload {
  userState: any;
  activeSession: any;
  recentTrades: any[];
  lastHumanSignalAt: string | null;
}

/**
 * Reads core 4F state, active /spark session, recent trades, and lastHumanSignalAt.
 */
export async function readTelemetrySensor(
  userId: string,
  options: {
    now?: Date;
    staleAfterMinutes?: number;
  } = {}
): Promise<SensorReading<TelemetrySensorPayload>> {
  const staleAfterMinutes = options.staleAfterMinutes ?? 60;
  const now = options.now || new Date();

  try {
    const [userState, activeSession, recentTrades] = await withFastTimeout(
      Promise.all([
        getUserState(userId),
        getActiveSession(userId),
        getRecentTrades(userId, 5),
      ]),
      1500
    );

    const signalDate =
      toValidDate((userState as any)?.lastHumanSignalAt) ||
      toValidDate(recentTrades[0]?.timestamp) ||
      toValidDate((userState as any)?.updatedAt);

    const ageMinutes = computeAgeMinutes(signalDate, now);
    return {
      source: "telemetry",
      available: true,
      updatedAt: signalDate ? signalDate.toISOString() : now.toISOString(),
      staleAfterMinutes,
      ageMinutes,
      payload: {
        userState,
        activeSession,
        recentTrades,
        lastHumanSignalAt: signalDate ? signalDate.toISOString() : null,
      },
    };
  } catch {
    return {
      source: "telemetry",
      available: false,
      updatedAt: null,
      staleAfterMinutes,
      ageMinutes: null,
      payload: null,
    };
  }
}
