/**
 * Fabric OS — Non-Blocking Bidirectional Bridge (Vercel → Cloudflare Cloud Brain)
 *
 * Forwards human interaction signals, busy windows, and live sensor readings
 * (FOCI, wearables, GitHub commits/PRs) to the stateful `fabric-cloud-brain`
 * Durable Object with a strict 1500ms timeout and zero error propagation.
 */

export interface CloudBridgeOptions {
  baseUrl?: string;
  apiSecret?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}

export interface CloudBridgeResult {
  sent: boolean;
  status?: number;
  reason?: "unconfigured" | "ok" | "http_error" | "error";
  error?: string;
}

export interface HumanSignalPayload {
  kind?: string;
  detail?: string;
  busyMinutes?: number;
}

export interface SensorForwardPayload {
  source: string;
  payload: Record<string, unknown>;
  available?: boolean;
  stale_after_minutes?: number;
  ttlMinutes?: number;
}

const DEFAULT_TIMEOUT_MS = 1500;

function resolveBridgeConfig(options: CloudBridgeOptions = {}): {
  baseUrl: string;
  apiSecret: string;
} {
  const baseUrl = (
    options.baseUrl ??
    process.env.FABRIC_CLOUD_BRAIN_URL ??
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  const apiSecret = (
    options.apiSecret ??
    process.env.FABRIC_API_SECRET ??
    ""
  ).trim();
  return { baseUrl, apiSecret };
}

async function sendToCloudBrain(
  endpointPath: string,
  body: Record<string, unknown>,
  options: CloudBridgeOptions = {},
  method: "POST" | "PUT" = "POST"
): Promise<CloudBridgeResult> {
  const { baseUrl, apiSecret } = resolveBridgeConfig(options);
  if (!baseUrl) {
    return { sent: false, reason: "unconfigured" };
  }

  const fetcher = options.fetcher ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (apiSecret) {
      headers["Authorization"] = `Bearer ${apiSecret}`;
    }

    const resp = await fetcher(`${baseUrl}${endpointPath}`, {
      method,
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!resp.ok) {
      return {
        sent: false,
        status: resp.status,
        reason: "http_error",
        error: `Cloud Brain HTTP ${resp.status}`,
      };
    }

    return { sent: true, status: resp.status, reason: "ok" };
  } catch (err) {
    return {
      sent: false,
      reason: "error",
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function forwardHumanSignal(
  payload: HumanSignalPayload,
  options: CloudBridgeOptions = {}
): Promise<CloudBridgeResult> {
  return sendToCloudBrain("/signal", payload as Record<string, unknown>, options, "POST");
}

export async function forwardSensorReading(
  payload: SensorForwardPayload,
  options: CloudBridgeOptions = {}
): Promise<CloudBridgeResult> {
  const normalizedBody: Record<string, unknown> = {
    source: payload.source,
    available: payload.available ?? true,
    stale_after_minutes: payload.stale_after_minutes ?? payload.ttlMinutes ?? 60,
    payload: payload.payload,
  };
  return sendToCloudBrain("/sensors", normalizedBody, options, "POST");
}

export async function syncWorkspaceFileToCloudBrain(
  filePath: string,
  content: string,
  options: CloudBridgeOptions = {}
): Promise<CloudBridgeResult> {
  return sendToCloudBrain(
    "/workspace/file",
    { path: filePath, content },
    options,
    "PUT"
  );
}

export async function syncConstitutionToCloudBrain(
  content: string,
  options: CloudBridgeOptions = {}
): Promise<CloudBridgeResult> {
  return syncWorkspaceFileToCloudBrain("/constitution.md", content, options);
}

export async function decideCloudApproval(
  id: string,
  decision: "approve" | "reject",
  params: { reason?: string; decidedBy?: string } = {},
  options: CloudBridgeOptions = {}
): Promise<CloudBridgeResult> {
  return sendToCloudBrain(
    "/approvals/decide",
    {
      id,
      decision,
      reason: params.reason,
      decidedBy: params.decidedBy ?? "telegram",
    },
    options,
    "POST"
  );
}

export async function steerCloudQuest(
  action: "push" | "next" | "pause",
  slug: string,
  options: CloudBridgeOptions = {}
): Promise<CloudBridgeResult> {
  const safeSlug = slug.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  return forwardHumanSignal(
    {
      kind: `quest_${action}`,
      detail: `cp:quest:${action}:${safeSlug}`,
    },
    options
  );
}

export interface TwinNightShiftPayload {
  action: "approve" | "swap" | "rest" | "custom";
  customTitle?: string;
  customGoal?: string;
}

export async function sendTwinNightShiftAction(
  payload: TwinNightShiftPayload,
  options: CloudBridgeOptions = {}
): Promise<CloudBridgeResult & { data?: Record<string, unknown> }> {
  const { baseUrl, apiSecret } = resolveBridgeConfig(options);
  if (!baseUrl) {
    return { sent: false, reason: "unconfigured" };
  }
  const fetcher = options.fetcher ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 4000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (apiSecret) headers["Authorization"] = `Bearer ${apiSecret}`;
    const resp = await fetcher(`${baseUrl}/twin/night-shift`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = (await resp.json().catch(() => undefined)) as
      | Record<string, unknown>
      | undefined;
    if (!resp.ok) {
      return {
        sent: false,
        status: resp.status,
        reason: "http_error",
        error: `Cloud Brain HTTP ${resp.status}`,
        data,
      };
    }
    return { sent: true, status: resp.status, reason: "ok", data };
  } catch (err) {
    return {
      sent: false,
      reason: "error",
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendTwinFeedback(
  payload: { rating: "useful" | "deeper" | "pivot"; questSlug?: string },
  options: CloudBridgeOptions = {}
): Promise<CloudBridgeResult & { data?: Record<string, unknown> }> {
  const { baseUrl, apiSecret } = resolveBridgeConfig(options);
  if (!baseUrl) {
    return { sent: false, reason: "unconfigured" };
  }
  const fetcher = options.fetcher ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 4000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (apiSecret) headers["Authorization"] = `Bearer ${apiSecret}`;
    const resp = await fetcher(`${baseUrl}/twin/feedback`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = (await resp.json().catch(() => undefined)) as
      | Record<string, unknown>
      | undefined;
    if (!resp.ok) {
      return {
        sent: false,
        status: resp.status,
        reason: "http_error",
        error: `Cloud Brain HTTP ${resp.status}`,
        data,
      };
    }
    return { sent: true, status: resp.status, reason: "ok", data };
  } catch (err) {
    return {
      sent: false,
      reason: "error",
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function triggerTwinQuestStep(
  params: { questId?: string; dryRun?: boolean; force?: boolean } = {},
  options: CloudBridgeOptions = {}
): Promise<CloudBridgeResult & { data?: Record<string, unknown> }> {
  const { baseUrl, apiSecret } = resolveBridgeConfig(options);
  if (!baseUrl) {
    return { sent: false, reason: "unconfigured" };
  }
  const fetcher = options.fetcher ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 15000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (apiSecret) headers["Authorization"] = `Bearer ${apiSecret}`;
    const resp = await fetcher(`${baseUrl}/quests/run`, {
      method: "POST",
      headers,
      body: JSON.stringify({ force: true, ...params }),
      signal: controller.signal,
    });
    const data = (await resp.json().catch(() => undefined)) as
      | Record<string, unknown>
      | undefined;
    if (!resp.ok) {
      return {
        sent: false,
        status: resp.status,
        reason: "http_error",
        error: `Cloud Brain HTTP ${resp.status}`,
        data,
      };
    }
    return { sent: true, status: resp.status, reason: "ok", data };
  } catch (err) {
    return {
      sent: false,
      reason: "error",
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function setCloudVoiceBriefings(
  enabled: boolean,
  options: CloudBridgeOptions = {}
): Promise<CloudBridgeResult> {
  return sendToCloudBrain("/twin/voice-settings", { enabled }, options, "POST");
}

export interface CloudVoiceResult {
  ok: boolean;
  buffer?: Buffer;
  mimeType?: string;
  filename?: string;
  provider?: string;
  error?: string;
}

export async function synthesizeCloudVoice(
  params: { text: string; speaker?: string },
  options: CloudBridgeOptions = {}
): Promise<CloudVoiceResult> {
  const { baseUrl, apiSecret } = resolveBridgeConfig(options);
  if (!baseUrl) {
    return { ok: false, error: "Cloud Brain URL unconfigured" };
  }
  const fetcher = options.fetcher ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 12000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (apiSecret) headers["Authorization"] = `Bearer ${apiSecret}`;
    const resp = await fetcher(`${baseUrl}/voice/speak`, {
      method: "POST",
      headers,
      body: JSON.stringify(params),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => resp.statusText);
      return { ok: false, error: `Cloud Voice HTTP ${resp.status}: ${errText.slice(0, 120)}` };
    }
    const arrayBuf = await resp.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    if (buffer.length === 0) {
      return { ok: false, error: "Cloud Voice returned empty audio" };
    }
    const mimeType = resp.headers.get("content-type") || "audio/mpeg";
    const provider = resp.headers.get("x-fabric-voice-provider") || "cloud-deepgram-aura";
    const ext = mimeType.includes("wav") ? "wav" : mimeType.includes("ogg") ? "ogg" : "mp3";
    return {
      ok: true,
      buffer,
      mimeType,
      filename: `fabric_briefing.${ext}`,
      provider,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}
