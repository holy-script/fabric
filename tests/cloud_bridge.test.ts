import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import {
  forwardHumanSignal,
  forwardSensorReading,
  type CloudBridgeOptions,
} from "../src/services/cloud-bridge.js";

describe("Fabric OS — Bidirectional Vercel ↔ Cloudflare Bridge", () => {
  const savedUrl = process.env.FABRIC_CLOUD_BRAIN_URL;
  const savedSecret = process.env.FABRIC_API_SECRET;

  beforeEach(() => {
    delete process.env.FABRIC_CLOUD_BRAIN_URL;
    delete process.env.FABRIC_API_SECRET;
  });

  afterEach(() => {
    if (savedUrl === undefined) delete process.env.FABRIC_CLOUD_BRAIN_URL;
    else process.env.FABRIC_CLOUD_BRAIN_URL = savedUrl;
    if (savedSecret === undefined) delete process.env.FABRIC_API_SECRET;
    else process.env.FABRIC_API_SECRET = savedSecret;
  });

  it("1. No-ops cleanly when FABRIC_CLOUD_BRAIN_URL is unset", async () => {
    let called = false;
    const opts: CloudBridgeOptions = {
      fetcher: (async () => {
        called = true;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    };

    const sigRes = await forwardHumanSignal({ detail: "test_signal" }, opts);
    const senRes = await forwardSensorReading({ source: "foci", payload: { rate: 14 } }, opts);

    expect(called).toBe(false);
    expect(sigRes.sent).toBe(false);
    expect(sigRes.reason).toBe("unconfigured");
    expect(senRes.sent).toBe(false);
    expect(senRes.reason).toBe("unconfigured");
  });

  it("2. Sends POST /signal with Bearer auth on human signal and busyMinutes", async () => {
    process.env.FABRIC_CLOUD_BRAIN_URL = "https://fabric-cloud-brain.example.workers.dev/";
    process.env.FABRIC_API_SECRET = "bridge-secret-123";

    const calls: Array<{ url: string; method?: string; headers?: Record<string, string>; body?: string }> = [];
    const opts: CloudBridgeOptions = {
      fetcher: (async (url: RequestInfo | URL, init?: RequestInit) => {
        calls.push({
          url: String(url),
          method: init?.method,
          headers: (init?.headers as Record<string, string>) || {},
          body: String(init?.body || ""),
        });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    };

    const res = await forwardHumanSignal(
      { kind: "busy", detail: "busy_120m", busyMinutes: 120 },
      opts
    );

    expect(res.sent).toBe(true);
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe("https://fabric-cloud-brain.example.workers.dev/signal");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].headers?.["Authorization"]).toBe("Bearer bridge-secret-123");
    const parsed = JSON.parse(calls[0].body || "{}");
    expect(parsed.kind).toBe("busy");
    expect(parsed.detail).toBe("busy_120m");
    expect(parsed.busyMinutes).toBe(120);
  });

  it("3. Sends POST /sensors for biometric/FOCI/GitHub telemetry", async () => {
    process.env.FABRIC_CLOUD_BRAIN_URL = "https://fabric-cloud-brain.example.workers.dev";
    process.env.FABRIC_API_SECRET = "bridge-secret-456";

    const calls: Array<{ url: string; body?: string }> = [];
    const opts: CloudBridgeOptions = {
      fetcher: (async (url: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(url), body: String(init?.body || "") });
        return new Response(JSON.stringify({ ok: true }), { status: 201 });
      }) as typeof fetch,
    };

    const res = await forwardSensorReading(
      {
        source: "foci",
        payload: { mentalState: "focus", respirationRate: 12.5 },
        ttlMinutes: 120,
      },
      opts
    );

    expect(res.sent).toBe(true);
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe("https://fabric-cloud-brain.example.workers.dev/sensors");
    const parsed = JSON.parse(calls[0].body || "{}");
    expect(parsed.source).toBe("foci");
    expect(parsed.available).toBe(true);
    expect(parsed.stale_after_minutes).toBe(120);
    expect(parsed.payload.mentalState).toBe("focus");

    // Canonical payload with explicit available: false & stale_after_minutes overrides defaults
    const res2 = await forwardSensorReading(
      {
        source: "android_adb",
        available: false,
        stale_after_minutes: 15,
        payload: { battery: 12 },
      },
      opts
    );
    expect(res2.sent).toBe(true);
    const parsed2 = JSON.parse(calls[1].body || "{}");
    expect(parsed2.available).toBe(false);
    expect(parsed2.stale_after_minutes).toBe(15);
  });

  it("4. Enforces fast 1500ms timeout and swallows network errors without throwing", async () => {
    process.env.FABRIC_CLOUD_BRAIN_URL = "https://fabric-cloud-brain.example.workers.dev";
    process.env.FABRIC_API_SECRET = "bridge-secret-789";

    // Network error case
    const errRes = await forwardHumanSignal(
      { detail: "err_test" },
      {
        fetcher: (async () => {
          throw new Error("ECONNRESET");
        }) as typeof fetch,
      }
    );
    expect(errRes.sent).toBe(false);
    expect(errRes.error).toContain("ECONNRESET");

    // Slow request aborted by timeout
    const start = Date.now();
    const timeoutRes = await forwardSensorReading(
      { source: "github", payload: { repo: "fabric" } },
      {
        timeoutMs: 80,
        fetcher: (async (_url: RequestInfo | URL, init?: RequestInit) => {
          return await new Promise<Response>((_, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(new Error("aborted"));
            });
          });
        }) as typeof fetch,
      }
    );
    const elapsed = Date.now() - start;
    expect(timeoutRes.sent).toBe(false);
    expect(elapsed).toBeLessThan(1000);
  });
});
