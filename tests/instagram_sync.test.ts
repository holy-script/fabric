import { describe, expect, test } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import {
  normalizeInstagramReelUrl,
  isReelAlreadyIngested,
  type SavedReelItem,
} from "../src/integrations/instagram/saved-poller.js";
import { isServerlessRuntime } from "../src/integrations/instagram/vault-ingester.js";
import {
  searchGraph,
  invalidateRecentKnowledgeCache,
} from "../src/graph/query.js";
import { executeInstagramSyncJob } from "../src/services/crons/scheduler.js";
import { createCronJob, type CronJobRecord } from "../src/db/crons.js";
import type { GraphNode } from "../src/graph/types.js";

function makeDummyCronJob(overrides: Partial<CronJobRecord> = {}): CronJobRecord {
  const nowIso = new Date().toISOString();
  return {
    id: "cron_ig_1",
    key: "ig_auto_sync",
    title: "Instagram Saved Reels Cloud Sync",
    userId: "1131646846",
    scheduleType: "interval",
    interval: "6h",
    intervalMinutes: 360,
    timezone: "Asia/Kolkata",
    jobType: "instagram_sync",
    message: "Auto-sync saved Instagram Reels",
    channel: "telegram",
    enabled: true,
    nextRunAt: nowIso,
    runCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    ...overrides,
  };
}

function makeDummyReel(code: string, title = "Sample Reel"): SavedReelItem {
  return {
    id: code,
    code,
    url: `https://www.instagram.com/reel/${code}/`,
    caption: title,
    title,
    author: "creator",
    timestamp: Math.floor(Date.now() / 1000),
    savedAt: new Date(),
    isVideo: true,
  };
}

describe("Cloud-Only Instagram Reels Pipeline", () => {
  test("normalizeInstagramReelUrl strips query params and normalizes /reels/ -> /reel/", () => {
    expect(
      normalizeInstagramReelUrl(
        "https://www.instagram.com/reels/ABC123xyz/?igsh=MW0x&utm_source=ig_web_copy_link"
      )
    ).toBe("https://www.instagram.com/reel/ABC123xyz/");

    expect(
      normalizeInstagramReelUrl("https://instagram.com/reel/ZZZ999?foo=bar#baz")
    ).toBe("https://www.instagram.com/reel/ZZZ999/");

    expect(
      normalizeInstagramReelUrl("https://www.instagram.com/p/POST42/?igsh=123")
    ).toBe("https://www.instagram.com/p/POST42/");
  });

  test("isReelAlreadyIngested checks Firestore remote fallback with canonical URL", async () => {
    let checkedUrl = "";
    const found = await isReelAlreadyIngested(
      "https://www.instagram.com/reels/NEVER_LOCAL_999/?igsh=tracking",
      {
        hasRemote: async (url) => {
          checkedUrl = url;
          return true;
        },
      }
    );
    expect(found).toBe(true);
    expect(checkedUrl).toBe("https://www.instagram.com/reel/NEVER_LOCAL_999/");

    const missing = await isReelAlreadyIngested(
      "https://www.instagram.com/reels/BRAND_NEW_777/?utm_source=share",
      {
        hasRemote: async () => false,
      }
    );
    expect(missing).toBe(false);
  });

  test("isServerlessRuntime detects VERCEL environment cleanly", () => {
    const prev = process.env.VERCEL;
    try {
      process.env.VERCEL = "1";
      expect(isServerlessRuntime()).toBe(true);
      delete process.env.VERCEL;
      delete process.env.VERCEL_ENV;
      delete process.env.AWS_LAMBDA_FUNCTION_NAME;
      expect(isServerlessRuntime()).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prev;
    }
  });

  test("searchGraph merges live Firestore recent-knowledge overlay and deduplicates", async () => {
    invalidateRecentKnowledgeCache();
    const overlayNodes: GraphNode[] = [
      {
        id: "fs_live_1",
        type: "concept",
        label: "Zettelkasten Quantum Indexing Protocol",
        description: "Freshly saved reel about spaced repetition graph links",
        weight: 1,
        properties: {
          tags: ["zettelkasten", "reels"],
          sourceUrl: "https://www.instagram.com/reel/LIVE123/",
          liveOverlay: true,
        },
      },
      {
        id: "fs_live_dup",
        type: "concept",
        label: "Zettelkasten Quantum Indexing Protocol",
        description: "Duplicate reel card",
        weight: 1,
        properties: {
          tags: ["zettelkasten"],
          sourceUrl: "https://www.instagram.com/reel/LIVE123/",
          liveOverlay: true,
        },
      },
    ];

    const res = await searchGraph("zettelkasten quantum", 10, {
      includeRecentOverlay: true,
      recentNodesOverride: overlayNodes,
    });

    const matches = res.nodes.filter((n) => n.label.includes("Zettelkasten Quantum"));
    expect(matches.length).toBe(1);
    expect(matches[0].properties.sourceUrl).toBe("https://www.instagram.com/reel/LIVE123/");
  });

  test("executeInstagramSyncJob skips silently when no session is configured", async () => {
    const job = makeDummyCronJob();
    const res = await executeInstagramSyncJob(job, {
      deps: {
        getSession: async () => null,
      },
    });
    expect(res.status).toBe("skipped");
    expect(res.ingestedCount).toBe(0);
    expect(res.reason).toContain("No Instagram session");
  });

  test("executeInstagramSyncJob ingests up to 5 new reels with skipVault=true", async () => {
    const job = makeDummyCronJob();
    const reels = [1, 2, 3, 4, 5, 6, 7].map((i) => makeDummyReel(`NEW_${i}`, `Reel ${i}`));
    const ingestedSkipVaultFlags: boolean[] = [];

    const res = await executeInstagramSyncJob(job, {
      deps: {
        getSession: async () => ({ sessionId: "fake_session_123" }),
        fetchReels: async () => reels,
        isIngested: async (url) => url.includes("NEW_1"),
        ingestReel: async (item, opts) => {
          ingestedSkipVaultFlags.push(Boolean(opts.skipVault));
          return {
            url: item.url,
            reelId: item.code,
            title: item.title,
            category: "strategy",
            quadrant: "Facts",
            author: item.author,
            takeaway: `Takeaway for ${item.code}`,
          };
        },
      },
    });

    expect(res.status).toBe("ok");
    expect(res.polledCount).toBe(7);
    expect(res.ingestedCount).toBe(5); // capped at 5 per run
    expect(ingestedSkipVaultFlags.every((f) => f === true)).toBe(true);
    expect(res.telegramText).toContain("Cloud Instagram Sync");
    expect(res.telegramText).toContain("Reel 2");
  });

  test("executeInstagramSyncJob auto-pauses and alerts on expired cookie (401/403)", async () => {
    const job = makeDummyCronJob();
    let pausedId = "";

    const res = await executeInstagramSyncJob(job, {
      deps: {
        getSession: async () => ({ sessionId: "expired_session" }),
        fetchReels: async () => {
          throw new Error("Instagram authentication failed (401). Session ID expired.");
        },
        pauseJob: async (id) => {
          pausedId = id;
        },
      },
    });

    expect(res.status).toBe("auth_error");
    expect(pausedId).toBe(job.id);
    expect(res.telegramText).toContain("/syncig session <new_sessionid>");
    expect(res.telegramText).toContain("Instagram Lite");
  });

  test("createCronJob accepts jobType: 'instagram_sync' in VALID_JOB_TYPES", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fabric-ig-cron-"));
    try {
      const filePath = path.join(tmpDir, "jobs.json");
      const { job } = await createCronJob(
        {
          key: "ig_cloud_sync_test",
          title: "Instagram Saved Reels Sync",
          interval: "6h",
          jobType: "instagram_sync",
          channel: "telegram",
          message: "Poll Instagram saved reels and index new items into Firestore",
        },
        {
          filePath,
          skipFirestore: true,
          skipWakeupSync: true,
          seedDefaults: false,
        }
      );

      expect(job.jobType).toBe("instagram_sync");
      expect(job.key).toBe("ig_cloud_sync_test");
      expect(job.enabled).toBe(true);
      expect(job.scheduleType).toBe("interval");
      expect(job.intervalMinutes).toBe(360);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
