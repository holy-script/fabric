import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { EventEmitter } from "events";
import {
  parseCronExpression,
  computeNextCronRun,
  computeNextIntervalRun,
  parseIntervalMinutes,
  parseTimeWindow,
  parseRunAtInput,
  validateTimezone,
  getScheduleSlotKey,
} from "../src/services/crons/parser.js";
import {
  syncQStashWakeup,
  verifyQStashSignature,
} from "../src/services/crons/qstash.js";
import {
  listCronJobs,
  getCronJob,
  createCronJob,
  updateCronJob,
  snoozeCronJob,
  deleteCronJob,
  type CronStoreOptions,
} from "../src/db/crons.js";
import {
  buildReminderActionKeyboard,
  dispatchDueCronJobs,
  triggerCronJobNow,
} from "../src/services/crons/scheduler.js";
import { cronsApiHandler, dispatchCronHandler } from "../src/handlers/cron.js";
import webhookHandler from "../api/webhook.js";
import mcpHandler from "../api/mcp.js";
import { executeFabricTool, FABRIC_MCP_TOOLS } from "../src/mcp/tools.js";
import { buildCronListPayload } from "../src/bot/commands/cron.js";
import { EXPECTED_CLIENT_SECRET, JWT_SIGNING_SECRET } from "../src/auth/api-auth.js";
import { mintJwt } from "../src/auth/jwt.js";

function createMockHttpReqRes(options: {
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  body?: string;
}) {
  const req = new EventEmitter() as any;
  req.method = options.method || "GET";
  req.url = options.url || "/api/crons";
  req.headers = options.headers || {};

  const res = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: "",
    setHeader(k: string, v: string) {
      this.headers[k.toLowerCase()] = v;
    },
    getHeader(k: string) {
      return this.headers[k.toLowerCase()];
    },
    write(chunk: any) {
      this.body += chunk.toString();
    },
    end(chunk?: any) {
      if (chunk) this.body += chunk.toString();
      this.finished = true;
    },
    finished: false,
  } as any;

  setTimeout(() => {
    if (options.body) {
      req.emit("data", Buffer.from(options.body));
    }
    req.emit("end");
  }, 2);

  return { req, res };
}

describe("Fabric OS — Dynamic Cron & Reminder Manager Suite", () => {
  let tmpDir: string;
  let storePath: string;
  let storeOptions: CronStoreOptions;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fabric-crons-test-"));
    storePath = path.join(tmpDir, "jobs.json");
    storeOptions = {
      filePath: storePath,
      skipFirestore: true,
      seedDefaults: true,
    };
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failures
    }
  });

  // =========================================================================
  // 1. Parser & Timezone Math
  // =========================================================================

  it("1. Parses 5-field cron expressions, aliases, steps, and macros", () => {
    const weekdaySpec = parseCronExpression("30 8 * * mon-fri");
    expect(weekdaySpec.minutes.has(30)).toBe(true);
    expect(weekdaySpec.hours.has(8)).toBe(true);
    expect(Array.from(weekdaySpec.daysOfWeek).sort()).toEqual([1, 2, 3, 4, 5]);

    const stepSpec = parseCronExpression("*/15 9-17 * * *");
    expect(Array.from(stepSpec.minutes).sort((a, b) => a - b)).toEqual([0, 15, 30, 45]);
    expect(stepSpec.hours.has(9)).toBe(true);
    expect(stepSpec.hours.has(17)).toBe(true);
    expect(stepSpec.hours.has(18)).toBe(false);

    const macroSpec = parseCronExpression("@weekdays");
    expect(macroSpec.normalized).toBe("0 9 * * 1-5");

    expect(() => parseCronExpression("bad cron")).toThrow();
    expect(() => parseCronExpression("65 * * * *")).toThrow();
    expect(() => validateTimezone("Invalid/Zone")).toThrow();
  });

  it("2. Computes exact nextRunAt in Asia/Kolkata (+05:30)", () => {
    // 2026-12-11T01:00:00Z = 2026-12-11 06:30 IST
    const from = new Date("2026-12-11T01:00:00.000Z");
    const next = computeNextCronRun("30 7 * * *", "Asia/Kolkata", from);
    // 07:30 IST = 02:00 UTC
    expect(next.toISOString()).toBe("2026-12-11T02:00:00.000Z");

    // After 07:30 IST (02:05Z), next run is tomorrow 07:30 IST (2026-12-12T02:00:00Z)
    const after = new Date("2026-12-11T02:05:00.000Z");
    const nextDay = computeNextCronRun("30 7 * * *", "Asia/Kolkata", after);
    expect(nextDay.toISOString()).toBe("2026-12-12T02:00:00.000Z");
  });

  it("3. Parses relative offsets and local wall-clock one-shot reminder times", () => {
    const base = new Date("2026-12-11T04:00:00.000Z"); // 09:30 IST
    const plus30 = parseRunAtInput("+30m", "Asia/Kolkata", base);
    expect(plus30.toISOString()).toBe("2026-12-11T04:30:00.000Z");

    const in2h = parseRunAtInput("in 2 hours", "Asia/Kolkata", base);
    expect(in2h.toISOString()).toBe("2026-12-11T06:00:00.000Z");

    const todayEvening = parseRunAtInput("today 18:30", "Asia/Kolkata", base);
    // 18:30 IST = 13:00 UTC
    expect(todayEvening.toISOString()).toBe("2026-12-11T13:00:00.000Z");

    const tomorrowMorning = parseRunAtInput("tomorrow 9am", "Asia/Kolkata", base);
    // 09:00 IST next day = 03:30 UTC
    expect(tomorrowMorning.toISOString()).toBe("2026-12-12T03:30:00.000Z");
  });

  // =========================================================================
  // 2. Dual-Tier Store CRUD & Seeded System Jobs
  // =========================================================================

  it("4. Seeds built-in morning_briefing and weekly_sentinel jobs and supports full CRUD", async () => {
    const initial = await listCronJobs({}, storeOptions);
    const keys = initial.map((j) => j.key);
    expect(keys).toContain("morning_briefing");
    expect(keys).toContain("weekly_sentinel");

    // Create a recurring reminder
    const created = await createCronJob(
      {
        key: "creatine_hydration",
        title: "Morning Creatine + Electrolytes",
        schedule: "0 8 * * *",
        timezone: "Asia/Kolkata",
        jobType: "reminder",
        message: "Take 5g creatine + 500ml water with sea salt.",
        channel: "telegram",
      },
      storeOptions
    );
    expect(created.updatedExisting).toBe(false);
    expect(created.job.key).toBe("creatine_hydration");
    expect(created.job.enabled).toBe(true);
    expect(created.job.nextRunAt).toBeTruthy();

    // Duplicate explicit key rejected unless upsert: true
    await expect(
      createCronJob(
        {
          key: "creatine_hydration",
          schedule: "0 9 * * *",
          message: "Duplicate check",
        },
        storeOptions
      )
    ).rejects.toThrow("already exists");

    // Update via updateCronJob
    const updated = await updateCronJob(
      "creatine_hydration",
      {
        schedule: "30 8 * * *",
        message: "Take 5g creatine + 600ml water.",
        channel: "both",
      },
      storeOptions
    );
    expect(updated.schedule).toBe("30 8 * * *");
    expect(updated.channel).toBe("both");

    // Soft-delete preserves deletion (never re-seeds deleted system jobs)
    const delSystem = await deleteCronJob("weekly_sentinel", storeOptions);
    expect(delSystem.deleted).toBe(true);

    const afterList = await listCronJobs({}, storeOptions);
    expect(afterList.some((j) => j.key === "weekly_sentinel")).toBe(false);
    expect(await getCronJob("weekly_sentinel", storeOptions)).toBeNull();
  });

  // =========================================================================
  // 3. Dispatcher, One-Shot Auto-Completion & Idempotency
  // =========================================================================

  it("5. Dispatches due reminders across Telegram & SMS, auto-completes one-shot, and prevents double-send", async () => {
    const sentTelegram: Array<{ userId: string; text: string }> = [];
    const sentSms: Array<{ to: string; text: string }> = [];

    const futureTime = new Date(Date.now() + 60_000).toISOString();
    const { job: onceJob } = await createCronJob(
      {
        key: "stretch_once",
        title: "Decompress Spine",
        scheduleType: "once",
        runAt: futureTime,
        jobType: "reminder",
        message: "Stand up and do 10 thoracic extensions.",
        channel: "both",
      },
      storeOptions
    );

    const recurringTime = new Date("2026-12-11T02:00:00.000Z"); // 07:30 IST
    const { job: recJob } = await createCronJob(
      {
        key: "daily_check",
        title: "Daily Focus Check",
        scheduleType: "cron",
        schedule: "*/30 * * * *",
        jobType: "reminder",
        message: "Check 4F focus balance.",
        channel: "telegram",
      },
      storeOptions
    );

    // Override nextRunAt to simulate due state at dispatchNow
    const dispatchNow = new Date(Math.max(Date.now() + 120_000, new Date(recJob.nextRunAt!).getTime() + 1000));

    const summary1 = await dispatchDueCronJobs({
      now: dispatchNow,
      storeOptions,
      telegramSender: async (userId, text) => {
        sentTelegram.push({ userId, text });
      },
      smsSender: async (to, text) => {
        sentSms.push({ to, text });
      },
    });

    expect(summary1.executedCount).toBeGreaterThanOrEqual(2);
    expect(sentTelegram.some((m) => m.text.includes("Decompress Spine"))).toBe(true);
    expect(sentSms.some((m) => m.text.includes("Decompress Spine"))).toBe(true);

    // One-shot job should now be disabled
    const reloadedOnce = await getCronJob(onceJob.id, storeOptions);
    expect(reloadedOnce?.enabled).toBe(false);
    expect(reloadedOnce?.nextRunAt).toBeNull();
    expect(reloadedOnce?.runCount).toBe(1);

    // Recurring job should have incremented runCount and advanced nextRunAt
    const reloadedRec = await getCronJob(recJob.id, storeOptions);
    expect(reloadedRec?.enabled).toBe(true);
    expect(reloadedRec?.runCount).toBe(1);
    expect(new Date(reloadedRec!.nextRunAt!).getTime()).toBeGreaterThan(dispatchNow.getTime());

    // Calling dispatch again at the exact same timestamp should not double-send
    const prevCount = sentTelegram.length;
    const summary2 = await dispatchDueCronJobs({
      now: dispatchNow,
      storeOptions,
      telegramSender: async (userId, text) => {
        sentTelegram.push({ userId, text });
      },
      smsSender: async (to, text) => {
        sentSms.push({ to, text });
      },
    });
    expect(summary2.executedCount).toBe(0);
    expect(sentTelegram.length).toBe(prevCount);
  });

  it("6. Supports on-demand manual trigger (including dryRun and prompt jobs)", async () => {
    const sent: string[] = [];
    const { job } = await createCronJob(
      {
        key: "ai_focus_prompt",
        title: "Evening Prompt Review",
        schedule: "0 20 * * *",
        jobType: "prompt",
        message: "Summarize top 3 priorities for tomorrow.",
      },
      storeOptions
    );

    const dry = await triggerCronJobNow(job.key, {
      storeOptions,
      dryRun: true,
      telegramSender: async (_u, text) => {
        sent.push(text);
      },
      promptGenerator: async () => "1. Ship API\n2. Run tests\n3. Rest",
    });
    expect(dry.status).toBe("ok");
    expect(dry.dryRun).toBe(true);
    expect(sent.length).toBe(0);

    const live = await triggerCronJobNow(job.key, {
      storeOptions,
      telegramSender: async (_u, text) => {
        sent.push(text);
      },
      promptGenerator: async () => "1. Ship API\n2. Run tests\n3. Rest",
    });
    expect(live.status).toBe("ok");
    expect(sent.length).toBe(1);
    expect(sent[0]).toContain("Ship API");
    // Manual trigger preserves scheduled cron nextRunAt
    const after = await getCronJob(job.key, storeOptions);
    expect(after?.enabled).toBe(true);
    expect(after?.runCount).toBe(1);
  });

  // =========================================================================
  // 4. REST API Handler (/api/crons & /api/cron?job=dispatch)
  // =========================================================================

  it("7. Enforces authentication and handles full REST CRUD on /api/crons", async () => {
    // 1. Unauthenticated -> 401
    const unauth = createMockHttpReqRes({ method: "GET", url: "/api/crons" });
    await cronsApiHandler(unauth.req, unauth.res, { storeOptions });
    expect(unauth.res.statusCode).toBe(401);

    const jwt = mintJwt({ sub: "fabric-gemini", type: "access_token" }, JWT_SIGNING_SECRET);

    // 2. POST create with JWT Bearer
    const createReqRes = createMockHttpReqRes({
      method: "POST",
      url: "/api/crons",
      headers: {
        authorization: `Bearer ${jwt}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        key: "api_test_reminder",
        title: "API Test Reminder",
        runAt: "+45m",
        message: "Check deployment health.",
      }),
    });
    await cronsApiHandler(createReqRes.req, createReqRes.res, { storeOptions });
    expect(createReqRes.res.statusCode).toBe(201);
    const createdJson = JSON.parse(createReqRes.res.body);
    expect(createdJson.job.key).toBe("api_test_reminder");
    expect(createdJson.job.nextRunLocal).toBeDefined();

    // 3. GET list via ?key= auth param (ensuring ?key=secret isn't confused with job key)
    const listViaQueryKey = createMockHttpReqRes({
      method: "GET",
      url: `/api/crons?key=${EXPECTED_CLIENT_SECRET}`,
    });
    await cronsApiHandler(listViaQueryKey.req, listViaQueryKey.res, { storeOptions });
    expect(listViaQueryKey.res.statusCode).toBe(200);
    expect(JSON.parse(listViaQueryKey.res.body).jobs.some((j: any) => j.key === "api_test_reminder")).toBe(true);

    // 4. GET single job via path /api/crons/:id with ?key= auth param
    const getReqRes = createMockHttpReqRes({
      method: "GET",
      url: `/api/crons/api_test_reminder?key=${EXPECTED_CLIENT_SECRET}`,
    });
    await cronsApiHandler(getReqRes.req, getReqRes.res, { storeOptions });
    expect(getReqRes.res.statusCode).toBe(200);
    expect(JSON.parse(getReqRes.res.body).job.title).toBe("API Test Reminder");

    // 4. PATCH update
    const patchReqRes = createMockHttpReqRes({
      method: "PATCH",
      url: "/api/crons/api_test_reminder",
      headers: {
        authorization: `Bearer ${EXPECTED_CLIENT_SECRET}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        message: "Check Vercel deployment logs.",
        enabled: false,
      }),
    });
    await cronsApiHandler(patchReqRes.req, patchReqRes.res, { storeOptions });
    expect(patchReqRes.res.statusCode).toBe(200);
    const patchedJson = JSON.parse(patchReqRes.res.body);
    expect(patchedJson.job.message).toBe("Check Vercel deployment logs.");
    expect(patchedJson.job.enabled).toBe(false);

    // 5. POST trigger on demand
    const delivered: string[] = [];
    const triggerReqRes = createMockHttpReqRes({
      method: "POST",
      url: "/api/crons",
      headers: {
        authorization: `Bearer ${jwt}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        action: "trigger",
        id: "api_test_reminder",
      }),
    });
    await cronsApiHandler(triggerReqRes.req, triggerReqRes.res, {
      storeOptions,
      dispatchOptions: {
        telegramSender: async (_u, text) => {
          delivered.push(text);
        },
      },
    });
    expect(triggerReqRes.res.statusCode).toBe(200);
    expect(delivered.length).toBe(1);
    expect(delivered[0]).toContain("Check Vercel deployment logs.");

    // 6. DELETE
    const delReqRes = createMockHttpReqRes({
      method: "DELETE",
      url: "/api/crons/api_test_reminder",
      headers: { "x-api-key": EXPECTED_CLIENT_SECRET },
    });
    await cronsApiHandler(delReqRes.req, delReqRes.res, { storeOptions });
    expect(delReqRes.res.statusCode).toBe(200);
    expect(JSON.parse(delReqRes.res.body).deleted).toBe(true);
  });

  it("8. Supports /api/cron?job=dispatch with Vercel cron header or Bearer auth", async () => {
    const unauth = createMockHttpReqRes({ method: "GET", url: "/api/cron?job=dispatch" });
    await dispatchCronHandler(unauth.req, unauth.res, { storeOptions });
    expect(unauth.res.statusCode).toBe(401);

    const authed = createMockHttpReqRes({
      method: "GET",
      url: "/api/cron?job=dispatch&dryRun=true",
      headers: { "x-vercel-cron": "1" },
    });
    await dispatchCronHandler(authed.req, authed.res, { storeOptions });
    expect(authed.res.statusCode).toBe(200);
    const json = JSON.parse(authed.res.body);
    expect(json.success).toBe(true);
    expect(json.checkedCount).toBeGreaterThanOrEqual(2);
  });

  // =========================================================================
  // 5. MCP Tools (fabric_cron_read & fabric_cron_write) & Gemini Casing
  // =========================================================================

  it("9. Exposes fabric_cron_read (readOnlyHint: true) and fabric_cron_write (readOnlyHint: false)", () => {
    const readTool = FABRIC_MCP_TOOLS.find((t) => t.name === "fabric_cron_read");
    const writeTool = FABRIC_MCP_TOOLS.find((t) => t.name === "fabric_cron_write");

    expect(readTool).toBeDefined();
    expect(writeTool).toBeDefined();
    expect(readTool?.annotations?.readOnlyHint).toBe(true);
    expect(readTool?.annotations?.destructiveHint).toBe(false);
    expect(writeTool?.annotations?.readOnlyHint).toBe(false);
  });

  it("10. Executes full MCP CRUD lifecycle with Gemini-style casing & spaced parameters", async () => {
    const sentMessages: string[] = [];
    const ctx = {
      cronStoreOptions: storeOptions,
      cronDispatchOptions: {
        telegramSender: async (_u: string, text: string) => {
          sentMessages.push(text);
        },
      },
    };

    // Read seeded crons
    const readInitial = await executeFabricTool("fabric_cron_read", { Limit: "10" }, ctx);
    expect(readInitial.isError).toBeFalsy();
    expect(readInitial.content[0].text).toContain("morning_briefing");

    // Create reminder with Gemini capitalized/spaced args
    const created = await executeFabricTool(
      "fabric_cron_write",
      {
        Action: "create",
        Key: "gemini_water_reminder",
        Title: "Hydration Check",
        "Run at": "+2h",
        Message: "Drink 500ml water now.",
        Channel: "telegram",
      },
      ctx
    );
    expect(created.isError).toBeFalsy();
    expect(created.content[0].text).toContain("Cron Job / Reminder Created");
    expect(created.content[0].text).toContain("gemini_water_reminder");

    // Update schedule to recurring cron
    const updated = await executeFabricTool(
      "fabric_cron_write",
      {
        Action: "update",
        Key: "gemini_water_reminder",
        Schedule: "0 10 * * *",
        "Schedule Type": "cron",
      },
      ctx
    );
    expect(updated.isError).toBeFalsy();
    expect(updated.content[0].text).toContain("Cron `0 10 * * *`");

    // Pause & resume
    const paused = await executeFabricTool(
      "fabric_cron_write",
      { action: "pause", id: "gemini_water_reminder" },
      ctx
    );
    expect(paused.isError).toBeFalsy();
    expect(paused.content[0].text).toContain("PAUSED");

    const resumed = await executeFabricTool(
      "fabric_cron_write",
      { action: "resume", id: "gemini_water_reminder" },
      ctx
    );
    expect(resumed.isError).toBeFalsy();
    expect(resumed.content[0].text).toContain("ACTIVE");

    // Trigger immediately
    const triggered = await executeFabricTool(
      "fabric_cron_write",
      { action: "trigger", id: "gemini_water_reminder" },
      ctx
    );
    expect(triggered.isError).toBeFalsy();
    expect(sentMessages.length).toBe(1);
    expect(sentMessages[0]).toContain("Drink 500ml water now.");

    // Delete
    const deleted = await executeFabricTool(
      "fabric_cron_write",
      { action: "delete", id: "gemini_water_reminder" },
      ctx
    );
    expect(deleted.isError).toBeFalsy();
    expect(deleted.content[0].text).toContain("Deleted");
  });

  // =========================================================================
  // 6. Telegram /cron Payload Formatting & Callback Size Limits
  // =========================================================================

  it("11. Formats Telegram /cron list safely within 64-byte inline callback limits", async () => {
    await createCronJob(
      {
        title: "Extremely Long Title That Should Produce A Safe Key Length For Telegram Buttons",
        schedule: "0 11 * * *",
        message: "Test callback size safety",
      },
      storeOptions
    );

    const jobs = await listCronJobs({}, storeOptions);
    const payload = buildCronListPayload(jobs);
    expect(payload.text).toContain("FABRIC SCHEDULED CRONS & REMINDERS");
    expect(payload.keyboard).toBeDefined();

    for (const row of payload.keyboard!.inline_keyboard) {
      for (const btn of row) {
        if ("callback_data" in btn && btn.callback_data) {
          expect(Buffer.byteLength(btn.callback_data, "utf8")).toBeLessThanOrEqual(64);
        }
      }
    }
  });

  // =========================================================================
  // 7. End-to-End Webhook Ingress & HTTP MCP JSON-RPC Integration
  // =========================================================================

  it("12. Routes /api/crons via api/webhook and serves fabric_cron_read/write via api/mcp", async () => {
    // Verify /api/webhook routes /api/crons -> cronsApiHandler (401 without auth, NOT Telegram webhook 200)
    const unauthWebhookCrons = createMockHttpReqRes({
      method: "GET",
      url: "/api/webhook?type=crons",
    });
    await webhookHandler(unauthWebhookCrons.req, unauthWebhookCrons.res);
    expect(unauthWebhookCrons.res.statusCode).toBe(401);

    const unauthPathCrons = createMockHttpReqRes({
      method: "GET",
      url: "/api/crons",
    });
    await webhookHandler(unauthPathCrons.req, unauthPathCrons.res);
    expect(unauthPathCrons.res.statusCode).toBe(401);

    const unauthDispatch = createMockHttpReqRes({
      method: "GET",
      url: "/api/cron?job=dispatch",
    });
    await webhookHandler(unauthDispatch.req, unauthDispatch.res);
    expect(unauthDispatch.res.statusCode).toBe(401);

    // Backup/restore default data/crons/jobs.json around live MCP HTTP integration call
    const defaultCronsFile = path.resolve(process.cwd(), "data/crons/jobs.json");
    const hadDefaultFile = fs.existsSync(defaultCronsFile);
    const prevContent = hadDefaultFile ? fs.readFileSync(defaultCronsFile, "utf-8") : null;
    const prevSkipFs = process.env.FABRIC_SKIP_FIRESTORE;
    process.env.FABRIC_SKIP_FIRESTORE = "1";

    try {
      const mcpWrite = createMockHttpReqRes({
        method: "POST",
        url: "/api/mcp",
        headers: {
          authorization: `Bearer ${EXPECTED_CLIENT_SECRET}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 101,
          method: "tools/call",
          params: {
            name: "fabric_cron_write",
            arguments: {
              action: "create",
              key: "e2e_mcp_cron_check",
              title: "E2E MCP Cron Check",
              run_at: "+1h",
              message: "Verify MCP end-to-end cron lifecycle",
            },
          },
        }),
      });
      await mcpHandler(mcpWrite.req, mcpWrite.res);
      expect(mcpWrite.res.statusCode).toBe(200);
      const writeJson = JSON.parse(mcpWrite.res.body);
      expect(writeJson.result.isError).toBeFalsy();
      expect(writeJson.result.content[0].text).toContain("e2e_mcp_cron_check");

      const mcpRead = createMockHttpReqRes({
        method: "POST",
        url: "/api/mcp",
        headers: {
          authorization: `Bearer ${EXPECTED_CLIENT_SECRET}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 102,
          method: "tools/call",
          params: {
            name: "fabric_cron_read",
            arguments: { id: "e2e_mcp_cron_check" },
          },
        }),
      });
      await mcpHandler(mcpRead.req, mcpRead.res);
      expect(mcpRead.res.statusCode).toBe(200);
      const readJson = JSON.parse(mcpRead.res.body);
      expect(readJson.result.isError).toBeFalsy();
      expect(readJson.result.content[0].text).toContain("E2E MCP Cron Check");

      const mcpDel = createMockHttpReqRes({
        method: "POST",
        url: "/api/mcp",
        headers: {
          authorization: `Bearer ${EXPECTED_CLIENT_SECRET}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 103,
          method: "tools/call",
          params: {
            name: "fabric_cron_write",
            arguments: { action: "delete", id: "e2e_mcp_cron_check", hard_delete: true },
          },
        }),
      });
      await mcpHandler(mcpDel.req, mcpDel.res);
      expect(mcpDel.res.statusCode).toBe(200);
      expect(JSON.parse(mcpDel.res.body).result.isError).toBeFalsy();
    } finally {
      if (prevSkipFs === undefined) {
        delete process.env.FABRIC_SKIP_FIRESTORE;
      } else {
        process.env.FABRIC_SKIP_FIRESTORE = prevSkipFs;
      }
      if (hadDefaultFile && prevContent !== null) {
        fs.writeFileSync(defaultCronsFile, prevContent, "utf-8");
      } else if (!hadDefaultFile && fs.existsSync(defaultCronsFile)) {
        fs.rmSync(defaultCronsFile, { force: true });
      }
    }
  });

  // =========================================================================
  // 8. Intervals, Active/Quiet Windows, Auto-Expiry & QStash Wakeup Bridge
  // =========================================================================

  it("13. Evaluates interval schedules, activeWindow, quietHours, and expiresAt cleanly", async () => {
    expect(parseIntervalMinutes("every 45m")).toBe(45);
    expect(parseIntervalMinutes("1.5h")).toBe(90);

    const activeWin = parseTimeWindow("09:00-21:30 mon-fri");
    const quietWin = parseTimeWindow("13:00-14:00");

    // 2026-12-11T07:15:00Z = Friday 12:45 IST -> +45m = 13:30 IST (inside quietHours 13:00-14:00)
    // Should advance cleanly to 14:01 IST (08:31Z)
    const fridayPreLunch = new Date("2026-12-11T07:15:00.000Z");
    const nextAllowed = computeNextIntervalRun(45, "Asia/Kolkata", fridayPreLunch, {
      activeWindow: activeWin,
      quietHours: quietWin,
    });
    expect(nextAllowed.toISOString()).toBe("2026-12-11T08:31:00.000Z");

    // Friday 21:20 IST (15:50Z) + 45m = 22:05 IST -> outside 09:00-21:30 mon-fri -> skips weekend -> Monday 09:00 IST (03:30Z)
    const fridayNight = new Date("2026-12-11T15:50:00.000Z");
    const nextMonday = computeNextIntervalRun(45, "Asia/Kolkata", fridayNight, {
      activeWindow: activeWin,
    });
    expect(nextMonday.toISOString()).toBe("2026-12-14T03:30:00.000Z");

    // Create interval job via MCP with active_window + expires_at in the past -> auto-disables
    const created = await executeFabricTool(
      "fabric_cron_write",
      {
        action: "create",
        key: "hydration_interval",
        title: "Hydration Loop",
        interval: "every 45m",
        active_window: "09:00-21:30",
        quiet_hours: "22:30-07:30",
        message: "Sip 250ml water + posture check.",
      },
      { cronStoreOptions: storeOptions }
    );
    expect(created.isError).toBeFalsy();
    expect(created.content[0].text).toContain("Interval `every 45m`");
    expect(created.content[0].text).toContain("09:00-21:30");

    // Auto-expiry when expiresAt has already passed at dispatch time
    const expiredJob = await createCronJob(
      {
        key: "expired_study_cron",
        schedule: "*/5 * * * *",
        expiresAt: new Date(Date.now() - 10_000).toISOString(),
        message: "Should expire immediately",
      },
      storeOptions
    );
    expect(expiredJob.job.enabled).toBe(false);
    expect(expiredJob.job.nextRunAt).toBeNull();
  });

  it("14. Verifies Upstash-Signature JWTs (current & next key rotation) and rejects forged signatures", async () => {
    const currentKey = "sig_test_current_key";
    const nextKey = "sig_test_next_key";
    const callbackUrl = "https://fabric-hq.vercel.app/api/cron?job=dispatch";
    const rawBody = JSON.stringify({ source: "qstash", trigger: "next_run_wakeup" });
    const nowSec = Math.floor(Date.now() / 1000);

    function mintQStashJwt(signingKey: string, overrides: Record<string, any> = {}) {
      const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
      const bodyHash = crypto.createHash("sha256").update(rawBody).digest("base64url");
      const payload = Buffer.from(
        JSON.stringify({
          iss: "Upstash",
          sub: callbackUrl,
          exp: nowSec + 300,
          nbf: nowSec - 10,
          body: bodyHash,
          ...overrides,
        })
      ).toString("base64url");
      const sig = crypto
        .createHmac("sha256", signingKey)
        .update(`${header}.${payload}`)
        .digest("base64url");
      return `${header}.${payload}.${sig}`;
    }

    // Valid current key
    const validJwt = mintQStashJwt(currentKey);
    expect(
      verifyQStashSignature({
        signature: validJwt,
        rawBody,
        expectedUrl: callbackUrl,
        currentSigningKey: currentKey,
        nextSigningKey: nextKey,
        nowSec,
      }).valid
    ).toBe(true);

    // Valid rotated next key
    const rotatedJwt = mintQStashJwt(nextKey);
    expect(
      verifyQStashSignature({
        signature: rotatedJwt,
        rawBody,
        expectedUrl: callbackUrl,
        currentSigningKey: currentKey,
        nextSigningKey: nextKey,
        nowSec,
      }).valid
    ).toBe(true);

    // Tampered body hash rejected
    expect(
      verifyQStashSignature({
        signature: validJwt,
        rawBody: '{"tampered":true}',
        expectedUrl: callbackUrl,
        currentSigningKey: currentKey,
        nextSigningKey: nextKey,
        nowSec,
      }).valid
    ).toBe(false);

    // HTTP dispatchCronHandler accepts verified Upstash-Signature
    const qstashReqRes = createMockHttpReqRes({
      method: "POST",
      url: "/api/cron?job=dispatch&dryRun=true",
      headers: {
        "content-type": "application/json",
        "upstash-signature": validJwt,
      },
      body: rawBody,
    });
    await dispatchCronHandler(qstashReqRes.req, qstashReqRes.res, {
      storeOptions,
      expectedQStashUrl: callbackUrl,
      qstashSigningKeys: { current: currentKey, next: nextKey },
    });
    expect(qstashReqRes.res.statusCode).toBe(200);
    expect(JSON.parse(qstashReqRes.res.body).success).toBe(true);

    // HTTP dispatchCronHandler rejects forged Upstash-Signature
    const forgedReqRes = createMockHttpReqRes({
      method: "POST",
      url: "/api/cron?job=dispatch",
      headers: {
        "content-type": "application/json",
        "upstash-signature": mintQStashJwt("wrong_key"),
      },
      body: rawBody,
    });
    await dispatchCronHandler(forgedReqRes.req, forgedReqRes.res, {
      storeOptions,
      expectedQStashUrl: callbackUrl,
      qstashSigningKeys: { current: currentKey, next: nextKey },
    });
    expect(forgedReqRes.res.statusCode).toBe(401);
  });

  it("15. Schedules, deduplicates, and cancels QStash next-run wakeups automatically", async () => {
    const fetchCalls: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
    let msgCounter = 0;
    const mockFetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = String(input);
      const method = (init?.method || "GET").toUpperCase();
      const headers = (init?.headers || {}) as Record<string, string>;
      fetchCalls.push({ url: urlStr, method, headers });
      if (method === "POST") {
        msgCounter++;
        return new Response(JSON.stringify({ messageId: `msg_${msgCounter}` }), { status: 200 });
      }
      return new Response("", { status: 200 });
    }) as typeof fetch;

    const metaPath = path.join(tmpDir, "qstash_wakeup.json");
    const baseNow = new Date("2026-12-13T10:00:00.000Z");
    const target1 = new Date("2026-12-13T10:30:00.000Z").toISOString();

    const r1 = await syncQStashWakeup(target1, {
      now: baseNow,
      skipFirestore: true,
      metaFilePath: metaPath,
      fetcher: mockFetcher,
      configOverride: {
        url: "https://qstash-us-east-1.upstash.io",
        token: "test_token",
        callbackUrl: "https://fabric-hq.vercel.app/api/cron?job=dispatch",
      },
    });
    expect(r1.action).toBe("scheduled");
    expect(r1.messageId).toBe("msg_1");
    expect(fetchCalls[0].headers["Upstash-Not-Before"]).toBe(
      String(Math.floor(new Date(target1).getTime() / 1000))
    );

    // Same timestamp -> unchanged (no duplicate QStash API call)
    const r2 = await syncQStashWakeup(target1, {
      now: baseNow,
      skipFirestore: true,
      metaFilePath: metaPath,
      fetcher: mockFetcher,
      configOverride: { url: "https://qstash-us-east-1.upstash.io", token: "test_token" },
    });
    expect(r2.action).toBe("unchanged");
    expect(fetchCalls.length).toBe(1);

    // Earlier timestamp -> cancels msg_1 and publishes msg_2
    const target2 = new Date("2026-12-13T10:15:00.000Z").toISOString();
    const r3 = await syncQStashWakeup(target2, {
      now: baseNow,
      skipFirestore: true,
      metaFilePath: metaPath,
      fetcher: mockFetcher,
      configOverride: { url: "https://qstash-us-east-1.upstash.io", token: "test_token" },
    });
    expect(r3.action).toBe("scheduled");
    expect(r3.messageId).toBe("msg_2");
    expect(fetchCalls[1].method).toBe("DELETE");
    expect(fetchCalls[1].url).toContain("/v2/messages/msg_1");
    expect(fetchCalls[2].method).toBe("POST");

    // Beyond 7 days -> skips publish
    const farFuture = new Date(baseNow.getTime() + 10 * 86400 * 1000).toISOString();
    const r4 = await syncQStashWakeup(farFuture, {
      now: baseNow,
      skipFirestore: true,
      metaFilePath: metaPath,
      fetcher: mockFetcher,
      configOverride: { url: "https://qstash-us-east-1.upstash.io", token: "test_token" },
    });
    expect(r4.action).toBe("beyond_7d_horizon");
  });

  it("16. Supports conditional suppression, webhook/htn_task jobs, and recentRuns audit history", async () => {
    const { job: condJob } = await createCronJob(
      {
        key: "sedentary_guard",
        title: "Sedentary Guard",
        schedule: "*/15 * * * *",
        condition: "if_no_active_spark",
        message: "Move for 5 minutes!",
      },
      storeOptions
    );

    const dispatchNow = new Date(new Date(condJob.nextRunAt!).getTime() + 1000);
    const telegramCalls: string[] = [];

    // Condition fails -> suppressed, recorded in recentRuns, advances nextRunAt
    const suppressed = await dispatchDueCronJobs({
      now: dispatchNow,
      storeOptions,
      conditionEvaluator: async () => ({
        pass: false,
        reason: "Suppressed: active /spark session is running.",
      }),
      telegramSender: async (_u, text) => {
        telegramCalls.push(text);
      },
    });
    expect(suppressed.skippedCount).toBeGreaterThanOrEqual(1);
    expect(telegramCalls.length).toBe(0);

    const afterSuppressed = await getCronJob("sedentary_guard", storeOptions);
    expect(afterSuppressed?.recentRuns?.length).toBe(1);
    expect(afterSuppressed?.recentRuns?.[0].status).toBe("skipped");
    expect(afterSuppressed?.recentRuns?.[0].suppressedReason).toContain("active /spark");

    // Verify fabric_cron_read renders recentRuns history
    const readRes = await executeFabricTool(
      "fabric_cron_read",
      { id: "sedentary_guard", include_history: true },
      { cronStoreOptions: storeOptions }
    );
    expect(readRes.content[0].text).toContain("Recent Runs (1)");
    expect(readRes.content[0].text).toContain("active /spark");

    // Webhook job execution
    const webhookHits: Array<{ url: string; body: string }> = [];
    const { job: whJob } = await createCronJob(
      {
        key: "notion_ping_hook",
        title: "Ping External Webhook",
        schedule: "0 12 * * *",
        jobType: "webhook",
        webhookUrl: "https://example.com/hook",
        webhookMethod: "POST",
        message: "Daily sync pulse",
      },
      storeOptions
    );
    expect(whJob.channel).toBe("webhook");

    const whRes = await triggerCronJobNow("notion_ping_hook", {
      storeOptions,
      fetcher: (async (url: RequestInfo | URL, init?: RequestInit) => {
        webhookHits.push({ url: String(url), body: String(init?.body || "") });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as typeof fetch,
    });
    expect(whRes.status).toBe("ok");
    expect(whRes.deliveredChannels).toContain("webhook");
    expect(webhookHits.length).toBe(1);
    expect(webhookHits[0].url).toBe("https://example.com/hook");
    expect(webhookHits[0].body).toContain("notion_ping_hook");
  });

  it("17. Builds <=64-byte interactive Done/Snooze/Pause buttons and supports snooze via MCP & store", async () => {
    const { job: onceJob } = await createCronJob(
      {
        key: "take_vitamins",
        title: "Take Vitamin D3 + Omega-3",
        runAt: "+10m",
        message: "Take with fatty meal.",
      },
      storeOptions
    );

    const kb = buildReminderActionKeyboard(onceJob);
    expect(kb).toBeDefined();
    for (const row of kb!.inline_keyboard) {
      for (const btn of row) {
        if ("callback_data" in btn && btn.callback_data) {
          expect(Buffer.byteLength(btn.callback_data, "utf8")).toBeLessThanOrEqual(64);
        }
      }
    }

    // Snooze one-shot updates same record
    const snzRes = await executeFabricTool(
      "fabric_cron_write",
      { action: "snooze", id: "take_vitamins", duration: "+30m" },
      { cronStoreOptions: storeOptions }
    );
    expect(snzRes.isError).toBeFalsy();
    expect(snzRes.content[0].text).toContain("Reminder Snoozed");

    // Snooze recurring creates follow-up reminder without overwriting recurring job
    await createCronJob(
      {
        key: "daily_standup",
        schedule: "0 9 * * *",
        message: "Review priorities.",
      },
      storeOptions
    );
    const recSnooze = await snoozeCronJob("daily_standup", "+20m", storeOptions);
    expect(recSnooze.createdFollowup).toBe(true);
    expect(recSnooze.job.scheduleType).toBe("once");
    expect(recSnooze.job.title).toContain("Snoozed:");
  });

  // =========================================================================
  // Phase 0B — Upstash-Only Cron Policy (No Vercel Crons)
  // =========================================================================

  it("18. Enforces Upstash QStash-only cron policy: vercel.json must not define crons", () => {
    const vercelConfigPath = path.resolve(process.cwd(), "vercel.json");
    const vercelConfig = JSON.parse(fs.readFileSync(vercelConfigPath, "utf-8"));
    const crons = vercelConfig.crons;
    expect(crons === undefined || (Array.isArray(crons) && crons.length === 0)).toBe(true);
  });

  // =========================================================================
  // Phase 0C — QStash Observability & Cold-Start Firestore Resilience
  // =========================================================================

  it("19. Returns safe QStash verification error code (no secrets) on invalid Upstash-Signature", async () => {
    const signingKey = "test_signing_key_secret_do_not_leak";
    const badToken = "eyJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJVcHN0YXNoIn0.invalid_sig";
    const { req, res } = createMockHttpReqRes({
      method: "POST",
      url: "/api/cron?job=dispatch",
      headers: {
        host: "fabric-hq.vercel.app",
        "x-forwarded-proto": "https",
        "upstash-signature": badToken,
        "content-type": "application/json",
      },
      body: JSON.stringify({ source: "qstash", trigger: "next_run_wakeup" }),
    });

    const warnings: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: any[]) => {
      warnings.push(args.map(String).join(" "));
    };
    try {
      await dispatchCronHandler(req, res, {
        storeOptions,
        qstashSigningKeys: { current: signingKey },
      });
    } finally {
      console.warn = origWarn;
    }

    expect(res.statusCode).toBe(401);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(false);
    expect(body.qstashError).toBe("invalid_signature");
    expect(res.body).not.toContain(signingKey);
    expect(warnings.some((w) => w.includes("invalid_signature"))).toBe(true);
    expect(warnings.some((w) => w.includes(signingKey))).toBe(false);
  });

  it("20. Configures cold-start-safe Firestore timeouts (>=5000ms) in cron store and QStash meta", () => {
    const cronDbSrc = fs.readFileSync(path.resolve(process.cwd(), "src/db/crons.ts"), "utf-8");
    const qstashSrc = fs.readFileSync(path.resolve(process.cwd(), "src/services/crons/qstash.ts"), "utf-8");

    const dbMatch = cronDbSrc.match(/DEFAULT_FIRESTORE_TIMEOUT_MS\s*=\s*(\d+)/);
    const qstashMatch = qstashSrc.match(/DEFAULT_TIMEOUT_MS\s*=\s*(\d+)/);

    expect(dbMatch).toBeTruthy();
    expect(Number(dbMatch![1])).toBeGreaterThanOrEqual(5000);
    expect(qstashMatch).toBeTruthy();
    expect(Number(qstashMatch![1])).toBeGreaterThanOrEqual(5000);
    expect(cronDbSrc).toContain("if (options?.seedDefaults !== false && !firestoreFailed)");
  });

  it("21. Reschedules QStash wakeup when callbackUrl drifts even with identical earliestNextRunAt", async () => {
    const fetchCalls: Array<{ url: string; method: string }> = [];
    let msgCounter = 0;
    const mockFetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = String(input);
      const method = (init?.method || "GET").toUpperCase();
      fetchCalls.push({ url: urlStr, method });
      if (method === "POST") {
        msgCounter++;
        return new Response(JSON.stringify({ messageId: `msg_${msgCounter}` }), { status: 200 });
      }
      return new Response("", { status: 200 });
    }) as typeof fetch;

    const metaPath = path.join(tmpDir, "qstash_drift.json");
    const baseNow = new Date("2026-12-28T02:00:00.000Z");
    const target = new Date("2026-12-28T02:30:00.000Z").toISOString();
    const oldCallback = "https://fabric-one-sage.vercel.app/api/cron?job=dispatch";
    const newCallback = "https://fabric-hq.vercel.app/api/cron?job=dispatch";

    const r1 = await syncQStashWakeup(target, {
      now: baseNow,
      skipFirestore: true,
      metaFilePath: metaPath,
      fetcher: mockFetcher,
      configOverride: {
        url: "https://qstash-us-east-1.upstash.io",
        token: "test_token",
        callbackUrl: oldCallback,
      },
    });
    expect(r1.action).toBe("scheduled");
    expect(r1.messageId).toBe("msg_1");
    expect(fetchCalls[0].url).toBe(`https://qstash-us-east-1.upstash.io/v2/publish/${oldCallback}`);

    // Same timestamp & same callbackUrl -> unchanged
    const r2 = await syncQStashWakeup(target, {
      now: baseNow,
      skipFirestore: true,
      metaFilePath: metaPath,
      fetcher: mockFetcher,
      configOverride: {
        url: "https://qstash-us-east-1.upstash.io",
        token: "test_token",
        callbackUrl: oldCallback,
      },
    });
    expect(r2.action).toBe("unchanged");
    expect(fetchCalls.length).toBe(1);

    // Same timestamp, drifted callbackUrl -> cancels msg_1 and publishes to newCallback
    const r3 = await syncQStashWakeup(target, {
      now: baseNow,
      skipFirestore: true,
      metaFilePath: metaPath,
      fetcher: mockFetcher,
      configOverride: {
        url: "https://qstash-us-east-1.upstash.io",
        token: "test_token",
        callbackUrl: newCallback,
      },
    });
    expect(r3.action).toBe("scheduled");
    expect(r3.messageId).toBe("msg_2");
    expect(fetchCalls[1].method).toBe("DELETE");
    expect(fetchCalls[1].url).toContain("/v2/messages/msg_1");
    expect(fetchCalls[2].method).toBe("POST");
    expect(fetchCalls[2].url).toBe(`https://qstash-us-east-1.upstash.io/v2/publish/${newCallback}`);

    const saved = JSON.parse(fs.readFileSync(metaPath, "utf-8"));
    expect(saved.callbackUrl).toBe(newCallback);
  });
});
