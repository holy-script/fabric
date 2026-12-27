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
