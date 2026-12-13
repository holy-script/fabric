import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import { EventEmitter } from "events";
import {
  parseCronExpression,
  computeNextCronRun,
  parseRunAtInput,
  validateTimezone,
  getScheduleSlotKey,
} from "../src/services/crons/parser.js";
import {
  listCronJobs,
  getCronJob,
  createCronJob,
  updateCronJob,
  deleteCronJob,
  type CronStoreOptions,
} from "../src/db/crons.js";
import {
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
      if (hadDefaultFile && prevContent !== null) {
        fs.writeFileSync(defaultCronsFile, prevContent, "utf-8");
      } else if (!hadDefaultFile && fs.existsSync(defaultCronsFile)) {
        fs.rmSync(defaultCronsFile, { force: true });
      }
    }
  });
});
