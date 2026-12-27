import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import {
  decideCloudApproval,
  forwardHumanSignal,
  forwardSensorReading,
  steerCloudQuest,
  syncConstitutionToCloudBrain,
  syncWorkspaceFileToCloudBrain,
  type CloudBridgeOptions,
} from "../src/services/cloud-bridge.js";
import { writeMemoryRecord } from "../src/db/memory.js";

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

  it("5. Sends PUT /workspace/file for constitution auto-sync and handles errors gracefully", async () => {
    const unconfigured = await syncConstitutionToCloudBrain("# Constitution");
    expect(unconfigured.sent).toBe(false);
    expect(unconfigured.reason).toBe("unconfigured");

    process.env.FABRIC_CLOUD_BRAIN_URL = "https://fabric-cloud-brain.example.workers.dev/";
    process.env.FABRIC_API_SECRET = "const-secret-99";

    const calls: Array<{ url: string; method?: string; headers?: Record<string, string>; body?: string }> = [];
    const okRes = await syncConstitutionToCloudBrain("# Fabric Constitution v2", {
      fetcher: (async (url: RequestInfo | URL, init?: RequestInit) => {
        calls.push({
          url: String(url),
          method: init?.method,
          headers: (init?.headers as Record<string, string>) || {},
          body: String(init?.body || ""),
        });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });

    expect(okRes.sent).toBe(true);
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe("https://fabric-cloud-brain.example.workers.dev/workspace/file");
    expect(calls[0].method).toBe("PUT");
    expect(calls[0].headers?.["Authorization"]).toBe("Bearer const-secret-99");
    expect(JSON.parse(calls[0].body || "{}")).toEqual({
      path: "/constitution.md",
      content: "# Fabric Constitution v2",
    });

    const httpErr = await syncWorkspaceFileToCloudBrain("/notes.md", "hi", {
      fetcher: (async () => new Response("nope", { status: 503 })) as typeof fetch,
    });
    expect(httpErr.sent).toBe(false);
    expect(httpErr.reason).toBe("http_error");
    expect(httpErr.status).toBe(503);
  });

  it("6. writeMemoryRecord triggers constitution sync ONLY for core/fabric_constitution", async () => {
    process.env.FABRIC_CLOUD_BRAIN_URL = "https://fabric-cloud-brain.example.workers.dev";
    process.env.FABRIC_API_SECRET = "mem-sync-secret";

    const originalFetch = globalThis.fetch;
    const calls: Array<{ url: string; method?: string; body?: string }> = [];
    globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(url),
        method: init?.method,
        body: String(init?.body || ""),
      });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const tmpFile = path.join(os.tmpdir(), `fabric_mem_test_${Date.now()}.json`);
    try {
      // Non-constitution record should NOT trigger Cloud Brain sync
      await writeMemoryRecord(
        { domain: "ops", key: "other_key", content: "Not a constitution" },
        { filePath: tmpFile, skipFirestore: true }
      );
      await new Promise((r) => setTimeout(r, 20));
      expect(calls.length).toBe(0);

      // Constitution record with skipCloudSync: true should NOT trigger sync
      await writeMemoryRecord(
        { domain: "core", key: "fabric_constitution", content: "Skipped" },
        { filePath: tmpFile, skipFirestore: true, skipCloudSync: true }
      );
      await new Promise((r) => setTimeout(r, 20));
      expect(calls.length).toBe(0);

      // Constitution record SHOULD trigger PUT /workspace/file
      await writeMemoryRecord(
        { domain: "core", key: "fabric_constitution", content: "# Live Constitution" },
        { filePath: tmpFile, skipFirestore: true }
      );
      await new Promise((r) => setTimeout(r, 20));
      expect(calls.length).toBe(1);
      expect(calls[0].url).toBe("https://fabric-cloud-brain.example.workers.dev/workspace/file");
      expect(calls[0].method).toBe("PUT");
      expect(JSON.parse(calls[0].body || "{}")).toEqual({
        path: "/constitution.md",
        content: "# Live Constitution",
      });
    } finally {
      globalThis.fetch = originalFetch;
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });

  it("decideCloudApproval forwards cp:approve and cp:reject decisions to /approvals/decide", async () => {
    const calls: Array<{ url: string; method?: string; auth?: string; body?: string }> = [];
    const fetcher = (async (url: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({
        url: String(url),
        method: init?.method,
        auth: headers["Authorization"],
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    process.env.FABRIC_CLOUD_BRAIN_URL = "https://fabric-cloud-brain.example.workers.dev";
    process.env.FABRIC_API_SECRET = "test-secret";

    const approveRes = await decideCloudApproval(
      "apr_123",
      "approve",
      { decidedBy: "tg_user_1" },
      { fetcher }
    );
    expect(approveRes).toEqual({ sent: true, status: 200, reason: "ok" });
    expect(calls[0].url).toBe("https://fabric-cloud-brain.example.workers.dev/approvals/decide");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].auth).toBe("Bearer test-secret");
    expect(JSON.parse(calls[0].body || "{}")).toEqual({
      id: "apr_123",
      decision: "approve",
      decidedBy: "tg_user_1",
    });

    const rejectRes = await decideCloudApproval(
      "apr_456",
      "reject",
      { reason: "not now", decidedBy: "tg_user_1" },
      { fetcher }
    );
    expect(rejectRes).toEqual({ sent: true, status: 200, reason: "ok" });
    expect(JSON.parse(calls[1].body || "{}")).toEqual({
      id: "apr_456",
      decision: "reject",
      reason: "not now",
      decidedBy: "tg_user_1",
    });
  });

  it("forwards cp:quest:* steering signals via steerCloudQuest", async () => {
    const captured: Array<{ url: string; body?: string }> = [];
    const fetcher: typeof fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      captured.push({
        url: String(input),
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    process.env.FABRIC_CLOUD_BRAIN_URL = "https://fabric-cloud-brain.example.workers.dev";
    process.env.FABRIC_API_SECRET = "test-secret";

    const res = await steerCloudQuest("push", "iitm-endterm-pyq-sprint", { fetcher });
    expect(res).toEqual({ sent: true, status: 200, reason: "ok" });
    expect(captured[0].url).toBe("https://fabric-cloud-brain.example.workers.dev/signal");
    expect(JSON.parse(captured[0].body || "{}")).toEqual({
      kind: "quest_push",
      detail: "cp:quest:push:iitm-endterm-pyq-sprint",
    });
  });
});
