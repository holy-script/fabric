import { Agent } from "agents";
import { Workspace } from "@cloudflare/computer";
import { isAuthorizedRequest } from "./auth.js";
import {
  PropertyGraph,
  type SensorReadingInput,
  type SqlExecutor,
  type SqlValue,
  type UpsertNodeInput,
} from "./graph.js";
import {
  evaluateOodaTick,
  getLocalTimeParts,
  runOptionalCronWatchdog,
  type OodaDecision,
} from "./ooda.js";
import { fetchCalendarSnapshot, type CalendarSnapshot } from "./calendar.js";
import {
  buildApprovalCardHtml,
  buildApprovalInlineKeyboard,
  buildInlineKeyboardForDecision,
  sendTelegramHtmlCard,
  sendTelegramVoiceNote,
  synthesizeOodaCard,
  type TelegramInlineKeyboard,
} from "./telegram.js";
import { synthesizeIntelligentSpokenScript, synthesizeSpeechCloud } from "./voice.js";
import {
  CloudflareWorkspaceAdapter,
  isAllowedWorkspacePath,
  type R2BucketLike,
  type WorkspaceAdapter,
} from "./workspace.js";
import {
  executeSandboxedCode,
  type DynamicWorkerLoaderLike,
} from "./codemode.js";
import { ApprovalQueue } from "./approvals.js";
import { runDreamConsolidation } from "./dream.js";
import { SkillStore, type SkillStatus } from "./skills.js";
import { planWithApprovalHarness } from "./think.js";
import { LlmRouter } from "./llm_router.js";
import {
  buildMorningTwinReportCard,
  buildNightShiftPromptCard,
  QuestEngine,
  type QuestKind,
  type QuestStatus,
} from "./quests.js";

export interface FabricBrainEnv extends Cloudflare.Env {
  FABRIC_BRAIN: DurableObjectNamespace<FabricBrainAgent>;
  FABRIC_ARTIFACTS?: R2BucketLike;
  LOADER?: DynamicWorkerLoaderLike;
  TIMEZONE?: string;
  QUIET_HOURS?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_USER_ID?: string;
  FABRIC_API_SECRET?: string;
  GEMINI_API_KEY?: string;
  FABRIC_GEMINI_MODEL?: string;
  GROQ_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  AI?: { run: (model: string, input: Record<string, unknown>) => Promise<any> };
  GOOGLE_CALENDAR_ICS_URL?: string;
  FABRIC_VERCEL_URL?: string;
  FABRIC_PUBLIC_URL?: string;
  ENABLE_CRON_WATCHDOG?: string;
  VOICE_BRIEFINGS_ENABLED?: string;
}

export interface FabricBrainState {
  lastNudgeAt: string | null;
  busyUntil: string | null;
  lastOodaAction: string | null;
  lastOodaAt: string | null;
  lastDreamAt?: string | null;
  lastCuratedAt?: string | null;
  lastQuestRunAt?: string | null;
  lastMorningReportAt?: string | null;
  lastNightShiftPromptAt?: string | null;
  nightShiftMode?: "approved" | "rest" | "pending";
  voiceBriefingsEnabled?: boolean;
}

export interface OodaExecutionResult {
  dryRun: boolean;
  decision: OodaDecision;
  calendar?: CalendarSnapshot;
  htmlMessage?: string;
  htmlSource?: "gemini" | "template";
  inlineKeyboard?: TelegramInlineKeyboard;
  telegramSent: boolean;
  telegramMode?: "html" | "html_no_style" | "plain_text";
  telegramError?: string;
  watchdog?: { called: boolean; ok: boolean; status?: number; error?: string };
}

const DEFAULT_CONSTITUTION = `# Fabric OS Behavioral Constitution v1

- Zero fixed buckets: model active threads via freeform tags and behavioral edges.
- Protect quiet hours (23:00-08:00 IST), busy windows, and >= 90m interjection cooldowns.
- Under prolonged silence (>= 24h), cut nudge frequency (>= 360m cooldown) and surface 1 nourishing atom with zero guilt.
- Favor 3-second State Probes and concrete 5-minute next atoms over lectures or dashboards.
- Suppress nudges automatically when a live calendar event is in progress.
- Never fabricate sensor readings: skip offline devices silently instead of mentioning missing logs.
`;

const DEFAULT_OODA_SOP = `# OODA Loop Standard Operating Procedure

1. Observe: Check human silence duration, fresh sensor readings, and starved graph nodes.
2. Orient: Enforce quiet hours, busy windows, and interjection budget.
3. Decide: Choose between noop, 3-second State Probe (>= 6h silence), or zero-guilt nourish wildcard (>= 24h).
4. Act: Dispatch concise Telegram message and log interaction without resetting human signal baseline.
`;

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export class FabricBrainAgent extends Agent<FabricBrainEnv, FabricBrainState> {
  initialState: FabricBrainState = {
    lastNudgeAt: null,
    busyUntil: null,
    lastOodaAction: null,
    lastOodaAt: null,
    lastDreamAt: null,
    lastCuratedAt: null,
    lastQuestRunAt: null,
    lastMorningReportAt: null,
    lastNightShiftPromptAt: null,
    nightShiftMode: "pending",
    voiceBriefingsEnabled: true,
  };

  private _graph?: PropertyGraph;
  private _workspace?: Workspace;
  private _workspaceAdapter?: WorkspaceAdapter;
  private _approvals?: ApprovalQueue;
  private _skills?: SkillStore;
  private _llmRouter?: LlmRouter;
  private _quests?: QuestEngine;

  private createSqlExecutor(): SqlExecutor {
    return {
      exec: <T extends Record<string, unknown>>(
        query: string,
        ...params: SqlValue[]
      ): T[] => {
        return this.ctx.storage.sql
          .exec<Record<string, SqlStorageValue>>(query, ...params)
          .toArray() as unknown as T[];
      },
    };
  }

  protected get graph(): PropertyGraph {
    if (!this._graph) {
      this._graph = new PropertyGraph(this.createSqlExecutor());
      this._graph.initSchema();
    }
    return this._graph;
  }

  protected get workspace(): Workspace {
    if (!this._workspace) {
      this._workspace = new Workspace({
        storage: this.ctx.storage,
        sessionId: "fabric-cloud-brain",
      });
    }
    return this._workspace;
  }

  protected get workspaceAdapter(): WorkspaceAdapter {
    if (!this._workspaceAdapter) {
      this._workspaceAdapter = new CloudflareWorkspaceAdapter({
        workspace: this.workspace,
        r2: this.env.FABRIC_ARTIFACTS,
      });
    }
    return this._workspaceAdapter;
  }

  protected get skills(): SkillStore {
    if (!this._skills) {
      this._skills = new SkillStore(this.workspaceAdapter);
    }
    return this._skills;
  }

  protected get llmRouter(): LlmRouter {
    if (!this._llmRouter) {
      this._llmRouter = new LlmRouter(this.createSqlExecutor(), {
        GEMINI_API_KEY: this.env.GEMINI_API_KEY,
        FABRIC_GEMINI_MODEL: this.env.FABRIC_GEMINI_MODEL,
        GROQ_API_KEY: this.env.GROQ_API_KEY,
        OPENROUTER_API_KEY: this.env.OPENROUTER_API_KEY,
        AI: this.env.AI,
      });
      this._llmRouter.initSchema();
    }
    return this._llmRouter;
  }

  protected get quests(): QuestEngine {
    if (!this._quests) {
      this._quests = new QuestEngine(
        this.createSqlExecutor(),
        this.workspaceAdapter,
        this.llmRouter,
        this.graph
      );
      this._quests.initSchema();
    }
    return this._quests;
  }

  protected get approvals(): ApprovalQueue {
    if (!this._approvals) {
      const queue = new ApprovalQueue(this.createSqlExecutor());
      queue.initSchema();
      queue.registerHandler("workspace_write", async (record) => {
        const path = String(record.payload.path ?? "").trim();
        const content = record.payload.content;
        if (!path || typeof content !== "string") {
          throw new Error("workspace_write requires string 'path' and 'content'");
        }
        return await this.workspaceAdapter.writeFile(path, content);
      });
      queue.registerHandler("graph_upsert", async (record) => {
        const payload = record.payload as unknown as UpsertNodeInput;
        if (!payload?.id || !payload?.title) {
          throw new Error("graph_upsert requires 'id' and 'title'");
        }
        return this.graph.upsertNode(payload);
      });
      queue.registerHandler("skill_upsert", async (record) => {
        const payload = record.payload as {
          slug?: string;
          title?: string;
          body?: string;
          status?: SkillStatus;
          triggers?: string[];
        };
        if (!payload?.slug || !payload?.title || typeof payload.body !== "string") {
          throw new Error("skill_upsert requires 'slug', 'title', and string 'body'");
        }
        return await this.skills.upsertSkill({
          slug: payload.slug,
          title: payload.title,
          body: payload.body,
          status: payload.status,
          triggers: payload.triggers,
        });
      });
      queue.registerHandler("code_exec", async (record) => {
        const code = String(record.payload.code ?? "");
        const res = await executeSandboxedCode({
          loader: this.env.LOADER,
          code,
          input: record.payload.input,
          allowOutbound: record.payload.allowOutbound === true,
        });
        if (!res.ok) {
          throw new Error(res.error ?? "Sandboxed code execution failed");
        }
        return res;
      });
      this._approvals = queue;
    }
    return this._approvals;
  }

  async onStart(): Promise<void> {
    this.graph.initSchema();
    this.approvals.initSchema();
    this.llmRouter.initSchema();
    this.quests.initSchema();
    this.quests.ensureStarterQuests();
    await this.ensureWorkspaceSeeded();
    // 15-minute OODA loop alarm (900 seconds, idempotent across DO restarts)
    await this.scheduleEvery(900, "runOodaAlarm");
  }

  async ensureWorkspaceSeeded(): Promise<void> {
    try {
      await this.workspaceAdapter.mkdir("/sops", { recursive: true });
      await this.workspaceAdapter.mkdir("/memory", { recursive: true });
      await this.seedFileIfMissing("/constitution.md", DEFAULT_CONSTITUTION);
      await this.seedFileIfMissing("/sops/ooda.md", DEFAULT_OODA_SOP);
      await this.skills.ensureSeeded();
    } catch {
      // Workspace initialization is non-fatal for graph/OODA operations
    }
  }

  private async seedFileIfMissing(
    path: string,
    content: string
  ): Promise<void> {
    const exists = await this.workspaceAdapter.fileExists(path);
    if (!exists) {
      await this.workspaceAdapter.writeFile(path, content);
    }
  }

  async readWorkspaceFile(path: string): Promise<string> {
    return await this.workspaceAdapter.readFile(path);
  }

  async writeWorkspaceFile(path: string, content: string): Promise<void> {
    await this.workspaceAdapter.writeFile(path, content);
  }

  async listWorkspaceFiles(prefix = "/"): Promise<string[]> {
    return await this.workspaceAdapter.ls(prefix);
  }

  async runOodaAlarm(): Promise<void> {
    const now = new Date();
    await this.executeOodaTick({ dryRun: false, now });
    await this.sendNightShiftPromptIfDue(now);
    await this.runAutonomousQuestIfDue(now);
    await this.sendMorningTwinReportIfDue(now);
    await this.runNightlyMaintenanceIfDue(now);
  }

  private isVoiceBriefingsEnabled(): boolean {
    if (this.env.VOICE_BRIEFINGS_ENABLED === "false" || this.env.VOICE_BRIEFINGS_ENABLED === "0") {
      return false;
    }
    return this.state.voiceBriefingsEnabled !== false;
  }

  private async maybeSendSpokenBriefing(
    spokenText: string,
    caption?: string
  ): Promise<{ sent: boolean; provider?: string; error?: string }> {
    if (!this.isVoiceBriefingsEnabled()) return { sent: false };
    if (!this.env.TELEGRAM_BOT_TOKEN || !this.env.TELEGRAM_USER_ID) return { sent: false };
    try {
      const refined = await synthesizeIntelligentSpokenScript(spokenText, {
        geminiApiKey: this.env.GEMINI_API_KEY,
        model: this.env.FABRIC_GEMINI_MODEL,
      });
      const tts = await synthesizeSpeechCloud({
        text: refined.script,
        env: this.env,
        speaker: "orion",
      });
      if (!tts.ok || !tts.audioBytes) {
        return { sent: false, error: tts.error };
      }
      const sendRes = await sendTelegramVoiceNote({
        botToken: this.env.TELEGRAM_BOT_TOKEN,
        chatId: this.env.TELEGRAM_USER_ID,
        audioBytes: tts.audioBytes,
        filename: tts.filename,
        mimeType: tts.mimeType,
        caption,
      });
      return { sent: sendRes.sent, provider: tts.provider, error: sendRes.error };
    } catch (err) {
      return { sent: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private isNightShiftResting(now: Date): boolean {
    if (this.state.nightShiftMode !== "rest") return false;
    const timezone = this.env.TIMEZONE ?? "Asia/Kolkata";
    const { hour, minute } = getLocalTimeParts(now, timezone);
    const localMinutes = hour * 60 + minute;
    // Rest mode holds from evening prompt until 07:30 IST next morning
    return localMinutes >= 21 * 60 || localMinutes < 7 * 60 + 30;
  }

  private async sendNightShiftPromptIfDue(
    now: Date,
    options: { force?: boolean; dryRun?: boolean } = {}
  ): Promise<{ triggered: boolean; sent: boolean; html?: string; voiceSent?: boolean; reason?: string }> {
    const timezone = this.env.TIMEZONE ?? "Asia/Kolkata";
    if (!options.force) {
      const { hour, minute } = getLocalTimeParts(now, timezone);
      const localMinutes = hour * 60 + minute;
      // 21:45 - 22:45 IST window (before 23:00 quiet hours)
      if (localMinutes < 21 * 60 + 45 || localMinutes > 22 * 60 + 45) {
        return { triggered: false, sent: false, reason: "outside_window" };
      }
      const lastMs = this.state.lastNightShiftPromptAt
        ? Date.parse(this.state.lastNightShiftPromptAt)
        : NaN;
      const hoursSince = Number.isFinite(lastMs)
        ? (now.getTime() - lastMs) / 3_600_000
        : Infinity;
      if (hoursSince < 16) {
        return { triggered: false, sent: false, reason: "already_sent_today" };
      }
    }

    this.quests.ensureStarterQuests(now);
    const card = buildNightShiftPromptCard({
      quests: this.quests.listQuests(20),
      freshSensors: this.graph.getFreshSensors(now),
      quotaSnapshot: this.llmRouter.getQuotaSnapshot(now),
      publicBaseUrl: this.env.FABRIC_PUBLIC_URL || this.env.FABRIC_VERCEL_URL || "https://fabric-hq.vercel.app",
    });

    if (options.dryRun) {
      return { triggered: true, sent: false, html: card.html, reason: "dry_run" };
    }

    if (!this.env.TELEGRAM_BOT_TOKEN || !this.env.TELEGRAM_USER_ID) {
      return { triggered: true, sent: false, html: card.html, reason: "telegram_unconfigured" };
    }

    const sendRes = await sendTelegramHtmlCard({
      botToken: this.env.TELEGRAM_BOT_TOKEN,
      chatId: this.env.TELEGRAM_USER_ID,
      html: card.html,
      inlineKeyboard: card.inlineKeyboard,
    });
    let voiceSent = false;
    if (sendRes.sent) {
      this.setState({
        ...this.state,
        lastNightShiftPromptAt: now.toISOString(),
        nightShiftMode: "pending",
      });
      const vRes = await this.maybeSendSpokenBriefing(
        card.spokenText,
        "🎙️ Night-Shift Handoff"
      );
      voiceSent = vRes.sent;
    }
    return { triggered: true, sent: sendRes.sent, html: card.html, voiceSent };
  }

  private async runAutonomousQuestIfDue(now: Date): Promise<void> {
    if (this.isNightShiftResting(now)) return;

    const lastMs = this.state.lastQuestRunAt ? Date.parse(this.state.lastQuestRunAt) : NaN;
    const elapsedMs = Number.isFinite(lastMs) ? now.getTime() - lastMs : Infinity;
    if (elapsedMs < 45 * 60_000) return;

    const snapshot = this.llmRouter.getQuotaSnapshot(now);
    const hasHeadroom = snapshot.providers.some((p) => p.backgroundHeadroomOpen);
    if (!hasHeadroom) return;

    try {
      const res = await this.quests.runNextQuestStep({ dryRun: false, now });
      if (res.ok && !res.skipped) {
        this.setState({ ...this.state, lastQuestRunAt: now.toISOString() });
      }
    } catch {
      // Non-fatal background quest error
    }
  }

  private async sendMorningTwinReportIfDue(
    now: Date,
    options: { force?: boolean; dryRun?: boolean } = {}
  ): Promise<{ triggered: boolean; sent: boolean; html?: string; voiceSent?: boolean; runsCount?: number; reason?: string }> {
    const timezone = this.env.TIMEZONE ?? "Asia/Kolkata";
    if (!options.force) {
      const { hour, minute } = getLocalTimeParts(now, timezone);
      const localMinutes = hour * 60 + minute;
      // 08:00 - 09:30 local time window
      if (localMinutes < 8 * 60 || localMinutes > 9 * 60 + 30) {
        return { triggered: false, sent: false, reason: "outside_window" };
      }

      const lastReportMs = this.state.lastMorningReportAt
        ? Date.parse(this.state.lastMorningReportAt)
        : NaN;
      const hoursSinceLast = Number.isFinite(lastReportMs)
        ? (now.getTime() - lastReportMs) / 3_600_000
        : Infinity;
      if (hoursSinceLast < 16) {
        return { triggered: false, sent: false, reason: "already_sent_today" };
      }
    }

    this.quests.ensureStarterQuests(now);
    const recentRuns = this.quests.listRunsSince(this.state.lastMorningReportAt ?? null, 10);
    const allQuests = this.quests.listQuests(100);
    const questsById = new Map(allQuests.map((q) => [q.id, q]));
    const quotaSnapshot = this.llmRouter.getQuotaSnapshot(now);
    const hasHeadroom = quotaSnapshot.providers.some((p) => p.backgroundHeadroomOpen);
    const idleReason =
      this.state.nightShiftMode === "rest"
        ? "Rested overnight at your request."
        : !hasHeadroom
        ? "All background LLM providers hit the 80% daily quota safety cap."
        : "No eligible quest completed overnight (check /quests or run 1 step manually).";

    const card = buildMorningTwinReportCard({
      runs: recentRuns,
      questsById,
      quotaSnapshot,
      idleReason: recentRuns.length === 0 ? idleReason : undefined,
      publicBaseUrl: this.env.FABRIC_PUBLIC_URL || this.env.FABRIC_VERCEL_URL || "https://fabric-hq.vercel.app",
    });

    if (options.dryRun) {
      return {
        triggered: true,
        sent: false,
        html: card.html,
        runsCount: recentRuns.length,
        reason: "dry_run",
      };
    }

    if (!this.env.TELEGRAM_BOT_TOKEN || !this.env.TELEGRAM_USER_ID) {
      return {
        triggered: true,
        sent: false,
        html: card.html,
        runsCount: recentRuns.length,
        reason: "telegram_unconfigured",
      };
    }

    try {
      const sendRes = await sendTelegramHtmlCard({
        botToken: this.env.TELEGRAM_BOT_TOKEN,
        chatId: this.env.TELEGRAM_USER_ID,
        html: card.html,
        inlineKeyboard: card.inlineKeyboard,
      });
      let voiceSent = false;
      if (sendRes.sent) {
        this.setState({
          ...this.state,
          lastMorningReportAt: now.toISOString(),
          nightShiftMode: "pending",
        });
        const vRes = await this.maybeSendSpokenBriefing(
          card.spokenText,
          "🎙️ Morning Digital Twin Debrief"
        );
        voiceSent = vRes.sent;
      }
      return {
        triggered: true,
        sent: sendRes.sent,
        html: card.html,
        voiceSent,
        runsCount: recentRuns.length,
      };
    } catch {
      return { triggered: true, sent: false, runsCount: recentRuns.length, reason: "send_error" };
    }
  }

  private async runNightlyMaintenanceIfDue(now: Date): Promise<void> {
    const timezone = this.env.TIMEZONE ?? "Asia/Kolkata";
    const { hour } = getLocalTimeParts(now, timezone);
    if (hour < 3 || hour >= 5) return;

    const lastDreamMs = this.state.lastDreamAt ? Date.parse(this.state.lastDreamAt) : NaN;
    const hoursSinceDream = Number.isFinite(lastDreamMs)
      ? (now.getTime() - lastDreamMs) / 3_600_000
      : Infinity;

    if (hoursSinceDream >= 20) {
      try {
        await runDreamConsolidation({
          graph: this.graph,
          workspace: this.workspaceAdapter,
          options: { now, lastDreamAt: this.state.lastDreamAt ?? null, dryRun: false },
        });
        this.setState({ ...this.state, lastDreamAt: now.toISOString() });
      } catch {
        // Non-fatal maintenance error
      }
    }

    const lastCuratedMs = this.state.lastCuratedAt ? Date.parse(this.state.lastCuratedAt) : NaN;
    const daysSinceCurate = Number.isFinite(lastCuratedMs)
      ? (now.getTime() - lastCuratedMs) / 86_400_000
      : Infinity;

    if (daysSinceCurate >= 7) {
      try {
        await this.skills.runCurator({ now, dryRun: false });
        this.setState({ ...this.state, lastCuratedAt: now.toISOString() });
      } catch {
        // Non-fatal curator error
      }
    }
  }

  async executeOodaTick(
    options: { dryRun?: boolean; now?: Date } = {}
  ): Promise<OodaExecutionResult> {
    const now = options.now ?? new Date();
    const dryRun = options.dryRun ?? false;
    const timezone = this.env.TIMEZONE ?? "Asia/Kolkata";

    const calendar = await fetchCalendarSnapshot(
      this.env.GOOGLE_CALENDAR_ICS_URL,
      { now, timezone }
    );
    if (calendar.available) {
      this.graph.recordSensor(
        {
          source: "calendar",
          available: true,
          updated_at: now.toISOString(),
          stale_after_minutes: 30,
          payload: {
            inEventNow: calendar.inEventNow,
            currentEventSummary: calendar.currentEventSummary,
            nextEventSummary: calendar.nextEventSummary,
            minutesUntilNextEvent: calendar.minutesUntilNextEvent,
            transitionReady: calendar.transitionReady,
          },
        },
        now
      );
    }

    const hoursSinceHumanSignal = this.graph.getHoursSinceLastHumanSignal(now);
    const freshSensors = this.graph.getFreshSensors(now);
    const starvedNodes = this.graph.findStarvedNodes(5);

    const decision = evaluateOodaTick({
      now,
      timezone,
      quietHours: this.env.QUIET_HOURS ?? "23:00-08:00",
      busyUntil: this.state.busyUntil,
      lastNudgeAt: this.state.lastNudgeAt,
      hoursSinceHumanSignal,
      freshSensors,
      starvedNodes,
      calendarSnapshot: calendar.available ? calendar : null,
    });

    const watchdogEnabled =
      this.env.ENABLE_CRON_WATCHDOG === "true" ||
      this.env.ENABLE_CRON_WATCHDOG === "1";
    const watchdog = await runOptionalCronWatchdog({
      vercelUrl: this.env.FABRIC_VERCEL_URL,
      apiSecret: this.env.FABRIC_API_SECRET,
      enabled: watchdogEnabled,
      dryRun,
    });

    let htmlMessage: string | undefined;
    let htmlSource: "gemini" | "template" | undefined;
    let inlineKeyboard: TelegramInlineKeyboard | undefined;
    let telegramSent = false;
    let telegramMode: "html" | "html_no_style" | "plain_text" | undefined;
    let telegramError: string | undefined;

    if (decision.shouldAct) {
      const constitution = await this.readWorkspaceFile("/constitution.md").catch(
        () => DEFAULT_CONSTITUTION
      );
      const card = await synthesizeOodaCard({
        decision,
        constitution,
        calendarSummary: calendar.available ? calendar.summaryText : undefined,
        geminiApiKey: this.env.GEMINI_API_KEY,
        model: this.env.FABRIC_GEMINI_MODEL ?? "gemini-3.5-flash-lite",
      });
      htmlMessage = card.html;
      htmlSource = card.source;
      inlineKeyboard = buildInlineKeyboardForDecision(decision);

      if (!dryRun) {
        if (this.env.TELEGRAM_BOT_TOKEN && this.env.TELEGRAM_USER_ID) {
          const sendRes = await sendTelegramHtmlCard({
            botToken: this.env.TELEGRAM_BOT_TOKEN,
            chatId: this.env.TELEGRAM_USER_ID,
            html: htmlMessage,
            inlineKeyboard,
          });
          telegramSent = sendRes.sent;
          telegramMode = sendRes.mode;
          telegramError = sendRes.error;
        }

        this.graph.recordInteraction(
          `ooda_${decision.action}`,
          decision.message ?? htmlMessage,
          now
        );
        this.setState({
          ...this.state,
          lastNudgeAt: now.toISOString(),
          lastOodaAction: decision.action,
          lastOodaAt: now.toISOString(),
        });
      }
    }

    return {
      dryRun,
      decision,
      calendar,
      htmlMessage,
      htmlSource,
      inlineKeyboard,
      telegramSent,
      telegramMode,
      telegramError,
      watchdog,
    };
  }

  async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    if (method === "GET" && path === "/health") {
      const now = new Date();
      let skillsCount = 0;
      try {
        skillsCount = (await this.skills.listSkills()).length;
      } catch {
        skillsCount = 0;
      }
      this.quests.ensureStarterQuests(now);
      const quotaSnapshot = this.llmRouter.getQuotaSnapshot(now);
      return jsonResponse({
        ok: true,
        service: "fabric-cloud-brain",
        timezone: this.env.TIMEZONE ?? "Asia/Kolkata",
        quietHours: this.env.QUIET_HOURS ?? "23:00-08:00",
        hoursSinceHumanSignal: this.graph.getHoursSinceLastHumanSignal(now),
        freshSensors: this.graph.getFreshSensors(now).length,
        starvedNodes: this.graph.findStarvedNodes(5).length,
        lastOodaAt: this.state.lastOodaAt,
        lastOodaAction: this.state.lastOodaAction,
        skillsCount,
        pendingApprovals: this.approvals.countPending(),
        lastDreamAt: this.state.lastDreamAt ?? null,
        lastCuratedAt: this.state.lastCuratedAt ?? null,
        questsCount: this.quests.listQuests(100).length,
        questRunsToday: this.quests.countRunsToday(now),
        quotaBurnPct: quotaSnapshot.aggregateBurnPct,
        lastQuestRunAt: this.state.lastQuestRunAt ?? null,
        lastMorningReportAt: this.state.lastMorningReportAt ?? null,
        lastNightShiftPromptAt: this.state.lastNightShiftPromptAt ?? null,
        nightShiftMode: this.state.nightShiftMode ?? "pending",
        voiceBriefingsEnabled: this.isVoiceBriefingsEnabled(),
        codeModeEnabled: Boolean(this.env.LOADER),
        r2SpilloverEnabled: Boolean(this.env.FABRIC_ARTIFACTS),
      });
    }

    if (!isAuthorizedRequest(request, this.env.FABRIC_API_SECRET)) {
      return jsonResponse(
        { error: "Unauthorized: valid Bearer token required" },
        401
      );
    }

    try {
      if (method === "GET" && path === "/graph/lens") {
        const rawTags = url.searchParams.get("tags") ?? "";
        const rawStates = url.searchParams.get("states") ?? "";
        const matchAll = url.searchParams.get("matchAll") === "1";
        const limit = Number(url.searchParams.get("limit") ?? "50");

        const tags = rawTags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean);
        const states = rawStates
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);

        const nodes = this.graph.queryByLens(tags, states, {
          matchAll,
          limit: Number.isFinite(limit) && limit > 0 ? limit : 50,
        });
        return jsonResponse({ ok: true, count: nodes.length, nodes });
      }

      if (method === "GET" && path === "/graph/search") {
        const q = url.searchParams.get("q") ?? "";
        const limit = Number(url.searchParams.get("limit") ?? "10");
        const nodes = this.graph.searchNodes(
          q,
          Number.isFinite(limit) && limit > 0 ? limit : 10
        );
        return jsonResponse({ ok: true, count: nodes.length, nodes });
      }

      if (method === "GET" && path === "/graph/traverse") {
        const startId = url.searchParams.get("id") ?? "";
        if (!startId) {
          return jsonResponse({ error: "Missing 'id' query parameter" }, 400);
        }
        const depth = Number(url.searchParams.get("depth") ?? "2");
        const direction = (url.searchParams.get("direction") ?? "both") as
          | "out"
          | "in"
          | "both";
        const asOf = url.searchParams.get("asOf");
        const results = this.graph.traverseNeighbors(
          startId,
          Number.isFinite(depth) && depth > 0 ? depth : 2,
          direction,
          asOf
        );
        return jsonResponse({ ok: true, count: results.length, asOf: asOf ?? null, results });
      }

      if (method === "GET" && path === "/graph/starved") {
        const limit = Number(url.searchParams.get("limit") ?? "5");
        const nodes = this.graph.findStarvedNodes(
          Number.isFinite(limit) && limit > 0 ? limit : 5
        );
        return jsonResponse({ ok: true, count: nodes.length, nodes });
      }

      if (method === "POST" && path === "/graph/node") {
        const body = (await request.json()) as UpsertNodeInput & {
          recordHumanSignal?: boolean;
        };
        if (!body?.id || !body?.title) {
          return jsonResponse(
            { error: "Fields 'id' and 'title' are required" },
            400
          );
        }
        const node = this.graph.upsertNode(body);
        if (body.recordHumanSignal !== false) {
          this.graph.recordInteraction("node_touch", node.id);
        }
        return jsonResponse({ ok: true, node }, 201);
      }

      if (method === "POST" && path === "/graph/edge") {
        const body = (await request.json()) as {
          source_id?: string;
          target_id?: string;
          relation?: string;
          weight?: number;
          valid_from?: string;
          supersedeExisting?: boolean;
        };
        if (!body?.source_id || !body?.target_id || !body?.relation) {
          return jsonResponse(
            {
              error:
                "Fields 'source_id', 'target_id', and 'relation' are required",
            },
            400
          );
        }
        const edge = this.graph.linkNodes(
          body.source_id,
          body.target_id,
          body.relation,
          body.weight ?? 1.0,
          new Date(),
          {
            valid_from: body.valid_from,
            supersedeExisting: body.supersedeExisting,
          }
        );
        return jsonResponse({ ok: true, edge }, 201);
      }

      if (method === "POST" && path === "/graph/edge/supersede") {
        const body = (await request.json()) as {
          source_id?: string;
          target_id?: string;
          relation?: string;
        };
        if (!body?.source_id || !body?.target_id || !body?.relation) {
          return jsonResponse(
            { error: "Fields 'source_id', 'target_id', and 'relation' are required" },
            400
          );
        }
        const edge = this.graph.supersedeEdge(
          body.source_id,
          body.target_id,
          body.relation
        );
        if (!edge) {
          return jsonResponse({ ok: false, error: "Edge not found" }, 404);
        }
        return jsonResponse({ ok: true, edge });
      }

      if (method === "POST" && path === "/sensors") {
        type IncomingSensor = Partial<SensorReadingInput> & {
          source?: string;
          ttlMinutes?: number;
        };
        const body = (await request.json()) as
          | IncomingSensor
          | { readings: IncomingSensor[] };
        const list = Array.isArray((body as { readings?: IncomingSensor[] }).readings)
          ? (body as { readings: IncomingSensor[] }).readings
          : [body as IncomingSensor];

        const recorded = list
          .filter((r): r is IncomingSensor & { source: string } =>
            Boolean(r && typeof r.source === "string" && r.source.trim().length > 0)
          )
          .map((r) => {
            const rawTtl = r.stale_after_minutes ?? r.ttlMinutes;
            const staleAfterMinutes =
              typeof rawTtl === "number" && Number.isFinite(rawTtl) && rawTtl > 0
                ? rawTtl
                : 60;
            return this.graph.recordSensor({
              source: r.source.trim(),
              available: typeof r.available === "boolean" ? r.available : true,
              updated_at:
                typeof r.updated_at === "string" ? r.updated_at : undefined,
              stale_after_minutes: staleAfterMinutes,
              payload: r.payload ?? null,
            });
          });

        if (recorded.length === 0) {
          return jsonResponse(
            { error: "At least one valid sensor reading is required" },
            400
          );
        }
        return jsonResponse({ ok: true, count: recorded.length, recorded }, 201);
      }

      if (method === "POST" && path === "/ooda/tick") {
        const queryDryRun =
          url.searchParams.get("dryRun") === "1" ||
          url.searchParams.get("dryRun") === "true";
        let bodyDryRun = false;
        if (request.headers.get("Content-Type")?.includes("application/json")) {
          const parsed = (await request.json().catch(() => ({}))) as {
            dryRun?: boolean;
          };
          bodyDryRun = parsed.dryRun === true;
        }
        const result = await this.executeOodaTick({
          dryRun: queryDryRun || bodyDryRun,
        });
        return jsonResponse({ ok: true, ...result });
      }

      if (method === "POST" && path === "/signal") {
        const body = (await request.json()) as {
          kind?: string;
          detail?: string;
          busyMinutes?: number;
          touchNodeId?: string;
        };
        const kind = body.kind ?? "human_signal";
        const detail = body.detail ?? null;
        const entry = this.graph.recordInteraction(kind, detail);
        if (typeof body.busyMinutes === "number" && body.busyMinutes > 0) {
          const busyUntil = new Date(
            Date.now() + body.busyMinutes * 60_000
          ).toISOString();
          this.setState({ ...this.state, busyUntil });
        }

        const approveMatch = detail ? detail.match(/^cp:approve:([a-zA-Z0-9_-]+)$/) : null;
        if (approveMatch) {
          const approval = await this.approvals.approveExecution(approveMatch[1], "telegram");
          return jsonResponse({ ok: true, interaction: entry, approval });
        }

        const rejectMatch = detail ? detail.match(/^cp:reject:([a-zA-Z0-9_-]+)$/) : null;
        if (rejectMatch) {
          const approval = this.approvals.rejectExecution(rejectMatch[1], undefined, {
            decidedBy: "telegram",
          });
          return jsonResponse({ ok: true, interaction: entry, approval });
        }

        const questPushMatch = detail
          ? detail.match(/^cp:quest:push:([a-zA-Z0-9_-]+)$/)
          : null;
        if (questPushMatch) {
          const quest = this.quests.boostQuestPriority(questPushMatch[1]);
          return jsonResponse({ ok: true, interaction: entry, action: "push", quest });
        }

        const questNextMatch = detail
          ? detail.match(/^cp:quest:next:([a-zA-Z0-9_-]+)$/)
          : null;
        if (questNextMatch) {
          const quest = this.quests.rotateToNextQuest(questNextMatch[1]);
          return jsonResponse({ ok: true, interaction: entry, action: "next", quest });
        }

        const questPauseMatch = detail
          ? detail.match(/^cp:quest:pause:([a-zA-Z0-9_-]+)$/)
          : null;
        if (questPauseMatch) {
          const quest = this.quests.setQuestStatus(questPauseMatch[1], "paused");
          return jsonResponse({ ok: true, interaction: entry, action: "pause", quest });
        }

        const doneMatch = detail ? detail.match(/^cp:done:([a-zA-Z0-9_-]+)$/) : null;
        const targetNodeId =
          (typeof body.touchNodeId === "string" && body.touchNodeId.trim()) ||
          doneMatch?.[1] ||
          null;
        const touchedNode = targetNodeId
          ? this.graph.touchNodeIfExists(targetNodeId, {
              incrementSessions: true,
            })
          : null;

        return jsonResponse({
          ok: true,
          interaction: entry,
          busyUntil: this.state.busyUntil,
          touchedNodeId: touchedNode?.id ?? null,
        });
      }

      if (method === "GET" && path === "/workspace/files") {
        const prefix = url.searchParams.get("prefix") ?? "/";
        const listed = await this.listWorkspaceFiles(prefix);
        const set = new Set<string>(listed);
        // Ensure canonical core brain files are surfaced clearly
        for (const corePath of [
          "/constitution.md",
          "/sops/ooda.md",
          "/memory/dream-latest.md",
        ]) {
          try {
            if (await this.workspaceAdapter.fileExists(corePath)) {
              set.add(corePath);
            }
          } catch {}
        }
        const files = Array.from(set)
          .filter((p) => isAllowedWorkspacePath(p, "read"))
          .sort();
        return jsonResponse({ ok: true, files });
      }

      if (method === "GET" && path === "/workspace/file") {
        const filePath = url.searchParams.get("path");
        if (!filePath) {
          return jsonResponse({ error: "Missing 'path' query parameter" }, 400);
        }
        if (!isAllowedWorkspacePath(filePath, "read")) {
          return jsonResponse({ ok: false, error: "Forbidden workspace path" }, 403);
        }
        const content = await this.readWorkspaceFile(filePath);
        return jsonResponse({
          ok: true,
          path: filePath,
          writable: isAllowedWorkspacePath(filePath, "write"),
          content,
        });
      }

      if ((method === "PUT" || method === "POST") && path === "/workspace/file") {
        const body = (await request.json()) as {
          path?: string;
          content?: string;
        };
        if (!body?.path || typeof body.content !== "string") {
          return jsonResponse(
            { error: "Fields 'path' and string 'content' are required" },
            400
          );
        }
        if (!isAllowedWorkspacePath(body.path, "write")) {
          return jsonResponse({ ok: false, error: "Forbidden workspace path" }, 403);
        }
        await this.writeWorkspaceFile(body.path, body.content);
        return jsonResponse({ ok: true, path: body.path });
      }

      if (method === "GET" && path === "/logs/recent") {
        const limit = Number(url.searchParams.get("limit") ?? "40");
        const now = new Date();
        const logs = this.graph.listRecentInteractions(
          Number.isFinite(limit) && limit > 0 ? limit : 40
        );
        const sensors = this.graph.getAllSensors(now);
        return jsonResponse({
          ok: true,
          logs,
          sensors,
          hoursSinceHumanSignal: this.graph.getHoursSinceLastHumanSignal(now),
          lastOodaAt: this.state.lastOodaAt,
          lastOodaAction: this.state.lastOodaAction,
        });
      }

      if (method === "GET" && path === "/graph/explore") {
        const q = url.searchParams.get("q") ?? "";
        const includeSuperseded = url.searchParams.get("includeSuperseded") !== "false";
        const limit = Number(url.searchParams.get("limit") ?? "60");
        const explored = this.graph.exploreGraph({
          q,
          includeSuperseded,
          limit: Number.isFinite(limit) && limit > 0 ? limit : 60,
        });
        return jsonResponse({
          ok: true,
          nodesCount: explored.nodes.length,
          edgesCount: explored.edges.length,
          ...explored,
        });
      }

      if (method === "POST" && path === "/code/exec") {
        const body = (await request.json()) as {
          code?: string;
          input?: unknown;
          timeoutMs?: number;
          allowOutbound?: boolean;
          requireApproval?: boolean;
          title?: string;
          summary?: string;
        };
        if (!body?.code || typeof body.code !== "string") {
          return jsonResponse({ error: "Field 'code' string is required" }, 400);
        }
        if (body.requireApproval) {
          const approval = this.approvals.requestApproval({
            actionType: "code_exec",
            title: body.title ?? "Sandboxed Code Execution",
            summary: body.summary ?? body.code.slice(0, 140),
            payload: {
              code: body.code,
              input: body.input,
              allowOutbound: body.allowOutbound === true,
            },
          });
          return jsonResponse({ ok: true, approvalRequired: true, approval }, 202);
        }
        const result = await executeSandboxedCode({
          loader: this.env.LOADER,
          code: body.code,
          input: body.input,
          timeoutMs: body.timeoutMs,
          allowOutbound: body.allowOutbound === true,
        });
        const status = result.mode === "not_configured" ? 501 : result.ok ? 200 : 400;
        return jsonResponse(result, status);
      }

      if (method === "GET" && path === "/approvals") {
        const statusParam = url.searchParams.get("status") ?? undefined;
        const limit = Number(url.searchParams.get("limit") ?? "50");
        const approvals = this.approvals.listApprovals(
          statusParam as any,
          Number.isFinite(limit) && limit > 0 ? limit : 50
        );
        return jsonResponse({ ok: true, count: approvals.length, approvals });
      }

      if (method === "POST" && path === "/approvals") {
        const body = (await request.json()) as {
          actionType?: string;
          title?: string;
          summary?: string;
          payload?: Record<string, unknown>;
          notifyTelegram?: boolean;
          dryRun?: boolean;
        };
        if (!body?.actionType || !body?.title || !body?.summary) {
          return jsonResponse(
            { error: "Fields 'actionType', 'title', and 'summary' are required" },
            400
          );
        }
        const approval = this.approvals.requestApproval({
          actionType: body.actionType,
          title: body.title,
          summary: body.summary,
          payload: body.payload ?? {},
        });

        let telegramSent = false;
        if (
          body.notifyTelegram !== false &&
          !body.dryRun &&
          this.env.TELEGRAM_BOT_TOKEN &&
          this.env.TELEGRAM_USER_ID
        ) {
          const sendRes = await sendTelegramHtmlCard({
            botToken: this.env.TELEGRAM_BOT_TOKEN,
            chatId: this.env.TELEGRAM_USER_ID,
            html: buildApprovalCardHtml({
              id: approval.id,
              actionType: approval.action_type,
              title: approval.title,
              summary: approval.summary,
            }),
            inlineKeyboard: buildApprovalInlineKeyboard(approval.id),
          });
          telegramSent = sendRes.sent;
        }
        return jsonResponse({ ok: true, approval, telegramSent }, 201);
      }

      if (method === "POST" && path === "/approvals/decide") {
        const body = (await request.json()) as {
          id?: string;
          decision?: "approve" | "reject";
          reason?: string;
          decidedBy?: string;
        };
        if (!body?.id || (body.decision !== "approve" && body.decision !== "reject")) {
          return jsonResponse(
            { error: "Fields 'id' and 'decision' ('approve' | 'reject') are required" },
            400
          );
        }
        const approval =
          body.decision === "approve"
            ? await this.approvals.approveExecution(body.id, body.decidedBy ?? "operator")
            : this.approvals.rejectExecution(body.id, body.reason, {
                decidedBy: body.decidedBy ?? "operator",
              });
        return jsonResponse({ ok: true, approval });
      }

      if (method === "POST" && (path === "/dream/consolidate" || path === "/dream/run")) {
        const queryDryRun =
          url.searchParams.get("dryRun") === "1" ||
          url.searchParams.get("dryRun") === "true";
        let bodyDryRun = false;
        if (request.headers.get("Content-Type")?.includes("application/json")) {
          const parsed = (await request.json().catch(() => ({}))) as { dryRun?: boolean };
          bodyDryRun = parsed.dryRun === true;
        }
        const dryRun = queryDryRun || bodyDryRun;
        const report = await runDreamConsolidation({
          graph: this.graph,
          workspace: this.workspaceAdapter,
          options: {
            lastDreamAt: this.state.lastDreamAt ?? null,
            dryRun,
          },
        });
        if (!dryRun) {
          this.setState({ ...this.state, lastDreamAt: report.ranAt });
        }
        return jsonResponse({ ok: true, ...report });
      }

      if (method === "GET" && path === "/skills") {
        await this.skills.ensureSeeded();
        const skills = await this.skills.listSkills();
        return jsonResponse({ ok: true, count: skills.length, skills });
      }

      if (method === "GET" && path === "/skills/item") {
        const slug = url.searchParams.get("slug") ?? "";
        if (!slug) {
          return jsonResponse({ error: "Missing 'slug' query parameter" }, 400);
        }
        const skill = await this.skills.getSkill(slug);
        if (!skill) {
          return jsonResponse({ ok: false, error: `Skill '${slug}' not found` }, 404);
        }
        return jsonResponse({ ok: true, skill });
      }

      if (method === "POST" && path === "/skills") {
        const body = (await request.json()) as {
          slug?: string;
          title?: string;
          body?: string;
          status?: SkillStatus;
          triggers?: string[];
          recordUse?: boolean;
        };
        if (!body?.slug) {
          return jsonResponse({ error: "Field 'slug' is required" }, 400);
        }
        if (body.recordUse) {
          const skill = await this.skills.recordSkillUse(body.slug);
          return jsonResponse({ ok: true, skill });
        }
        if (!body.title || typeof body.body !== "string") {
          return jsonResponse(
            { error: "Fields 'title' and string 'body' are required" },
            400
          );
        }
        const skill = await this.skills.upsertSkill({
          slug: body.slug,
          title: body.title,
          body: body.body,
          status: body.status,
          triggers: body.triggers,
        });
        return jsonResponse({ ok: true, skill }, 201);
      }

      if (method === "POST" && path === "/skills/curate") {
        const queryDryRun =
          url.searchParams.get("dryRun") === "1" ||
          url.searchParams.get("dryRun") === "true";
        let bodyDryRun = false;
        if (request.headers.get("Content-Type")?.includes("application/json")) {
          const parsed = (await request.json().catch(() => ({}))) as { dryRun?: boolean };
          bodyDryRun = parsed.dryRun === true;
        }
        const dryRun = queryDryRun || bodyDryRun;
        const report = await this.skills.runCurator({ dryRun });
        if (!dryRun) {
          this.setState({ ...this.state, lastCuratedAt: report.ranAt });
        }
        return jsonResponse({ ok: true, ...report });
      }

      if (method === "GET" && path === "/quotas") {
        return jsonResponse({ ok: true, ...this.llmRouter.getQuotaSnapshot() });
      }

      if (method === "GET" && path === "/quests") {
        this.quests.ensureStarterQuests();
        return jsonResponse({
          ok: true,
          quests: this.quests.listQuests(50),
          recentRuns: this.quests.listRecentRuns(20),
          lastQuestRunAt: this.state.lastQuestRunAt ?? null,
          lastMorningReportAt: this.state.lastMorningReportAt ?? null,
        });
      }

      if (method === "POST" && path === "/quests") {
        const body = (await request.json()) as {
          slug?: string;
          title?: string;
          kind?: QuestKind;
          goal?: string;
          status?: QuestStatus;
          priority?: number;
          target_node_id?: string | null;
        };
        if (!body?.slug) {
          return jsonResponse({ error: "Field 'slug' is required" }, 400);
        }
        if (body.status && !body.title && !body.goal) {
          const updated = this.quests.setQuestStatus(body.slug, body.status);
          if (!updated) {
            return jsonResponse({ ok: false, error: `Quest '${body.slug}' not found` }, 404);
          }
          return jsonResponse({ ok: true, quest: updated });
        }
        if (!body.title || !body.goal || !body.kind) {
          return jsonResponse(
            { error: "Fields 'slug', 'title', 'kind', and 'goal' are required" },
            400
          );
        }
        const quest = this.quests.upsertQuest({
          slug: body.slug,
          title: body.title,
          kind: body.kind,
          goal: body.goal,
          status: body.status,
          priority: body.priority,
          target_node_id: body.target_node_id,
        });
        return jsonResponse({ ok: true, quest }, 201);
      }

      if (method === "POST" && path === "/quests/run") {
        const queryDryRun =
          url.searchParams.get("dryRun") === "1" ||
          url.searchParams.get("dryRun") === "true";
        let body: { questId?: string; dryRun?: boolean; force?: boolean } = {};
        if (request.headers.get("Content-Type")?.includes("application/json")) {
          body = (await request.json().catch(() => ({}))) as {
            questId?: string;
            dryRun?: boolean;
            force?: boolean;
          };
        }
        const dryRun = queryDryRun || body.dryRun === true;
        const result = await this.quests.runNextQuestStep({
          questId: body.questId,
          dryRun,
          force: body.force ?? true,
        });
        if (!dryRun && result.ok && !result.skipped) {
          this.setState({ ...this.state, lastQuestRunAt: new Date().toISOString() });
        }
        return jsonResponse(result, result.ok ? 200 : 503);
      }

      if (method === "GET" && path === "/quests/artifact") {
        const slug = url.searchParams.get("slug") ?? "";
        if (!slug) {
          return jsonResponse({ error: "Missing 'slug' query parameter" }, 400);
        }
        try {
          const content = await this.quests.readArtifact(slug);
          return jsonResponse({ ok: true, slug, path: `/quests/${slug}.md`, content });
        } catch {
          return jsonResponse(
            { ok: false, error: `Artifact for quest '${slug}' not found` },
            404
          );
        }
      }

      if (method === "POST" && path === "/internal/alarm") {
        await this.runOodaAlarm();
        return jsonResponse({
          ok: true,
          ranAt: new Date().toISOString(),
          lastOodaAt: this.state.lastOodaAt,
          lastOodaAction: this.state.lastOodaAction,
          lastQuestRunAt: this.state.lastQuestRunAt ?? null,
          lastMorningReportAt: this.state.lastMorningReportAt ?? null,
          lastNightShiftPromptAt: this.state.lastNightShiftPromptAt ?? null,
          nightShiftMode: this.state.nightShiftMode ?? "pending",
        });
      }

      if (method === "POST" && path === "/voice/speak") {
        const body = (await request.json().catch(() => ({}))) as {
          text?: string;
          speaker?: string;
        };
        if (!body?.text || !body.text.trim()) {
          return jsonResponse({ ok: false, error: "Field 'text' is required" }, 400);
        }
        const tts = await synthesizeSpeechCloud({
          text: body.text,
          env: this.env,
          speaker: body.speaker,
        });
        if (!tts.ok || !tts.audioBytes) {
          return jsonResponse({ ok: false, error: tts.error ?? "TTS synthesis failed" }, 502);
        }
        return new Response(tts.audioBytes as BodyInit, {
          status: 200,
          headers: {
            "Content-Type": tts.mimeType || "audio/mpeg",
            "X-Fabric-Voice-Provider": tts.provider || "unknown",
            "Cache-Control": "no-store",
          },
        });
      }

      if (method === "POST" && path === "/twin/voice-settings") {
        const body = (await request.json().catch(() => ({}))) as { enabled?: boolean };
        const enabled = body.enabled !== false;
        this.setState({ ...this.state, voiceBriefingsEnabled: enabled });
        return jsonResponse({ ok: true, voiceBriefingsEnabled: enabled });
      }

      if (method === "POST" && path === "/twin/night-shift") {
        const body = (await request.json().catch(() => ({}))) as {
          action?: "approve" | "swap" | "rest" | "custom";
          customTitle?: string;
          customGoal?: string;
        };
        this.quests.ensureStarterQuests();
        const action = body.action;
        if (action === "approve") {
          this.setState({ ...this.state, nightShiftMode: "approved" });
          return jsonResponse({ ok: true, nightShiftMode: "approved" });
        }
        if (action === "rest") {
          this.setState({ ...this.state, nightShiftMode: "rest" });
          return jsonResponse({ ok: true, nightShiftMode: "rest" });
        }
        if (action === "swap") {
          const active = this.quests.listQuests(10).find((q) => q.status === "active" || q.status === "queued");
          const swapped = active ? this.quests.rotateToNextQuest(active.slug) : null;
          this.setState({ ...this.state, nightShiftMode: "approved" });
          return jsonResponse({ ok: true, nightShiftMode: "approved", quest: swapped });
        }
        if (action === "custom") {
          const title = (body.customTitle || body.customGoal || "Custom Overnight Task").trim().slice(0, 80);
          const goal = (body.customGoal || title).trim();
          const slug = `custom-${Date.now().toString(36)}`;
          const quest = this.quests.upsertQuest({
            slug,
            title,
            kind: "deep_research",
            goal,
            status: "active",
            priority: 10,
          });
          this.setState({ ...this.state, nightShiftMode: "approved" });
          return jsonResponse({ ok: true, nightShiftMode: "approved", quest }, 201);
        }
        return jsonResponse(
          { ok: false, error: "Field 'action' must be one of approve | swap | rest | custom" },
          400
        );
      }

      if (method === "POST" && path === "/twin/feedback") {
        const body = (await request.json().catch(() => ({}))) as {
          rating?: "useful" | "deeper" | "pivot";
          questSlug?: string;
        };
        const rating = body.rating;
        if (rating !== "useful" && rating !== "deeper" && rating !== "pivot") {
          return jsonResponse(
            { ok: false, error: "Field 'rating' must be useful | deeper | pivot" },
            400
          );
        }
        this.quests.ensureStarterQuests();
        let updatedQuest = null;
        if (rating === "deeper" && body.questSlug) {
          updatedQuest = this.quests.boostQuestPriority(body.questSlug);
        } else if (rating === "pivot" && body.questSlug) {
          updatedQuest = this.quests.rotateToNextQuest(body.questSlug);
        }
        this.graph.recordInteraction(`twin_fb_${rating}`, body.questSlug ?? null);
        return jsonResponse({ ok: true, rating, quest: updatedQuest });
      }

      if (method === "POST" && path === "/twin/night-shift/trigger") {
        const body = (await request.json().catch(() => ({}))) as { dryRun?: boolean };
        const res = await this.sendNightShiftPromptIfDue(new Date(), {
          force: true,
          dryRun: body.dryRun === true,
        });
        return jsonResponse({ ok: true, ...res });
      }

      if (method === "POST" && path === "/twin/morning-report/trigger") {
        const body = (await request.json().catch(() => ({}))) as { dryRun?: boolean };
        const res = await this.sendMorningTwinReportIfDue(new Date(), {
          force: true,
          dryRun: body.dryRun === true,
        });
        return jsonResponse({ ok: true, ...res });
      }

      if (method === "POST" && path === "/think/plan") {
        const body = (await request.json()) as {
          goal?: string;
          queueApprovals?: boolean;
        };
        if (!body?.goal || typeof body.goal !== "string") {
          return jsonResponse({ error: "Field 'goal' string is required" }, 400);
        }
        const plan = await planWithApprovalHarness({
          goal: body.goal,
          graph: this.graph,
          workspace: this.workspaceAdapter,
          approvals: this.approvals,
          geminiApiKey: this.env.GEMINI_API_KEY,
          model: this.env.FABRIC_GEMINI_MODEL ?? "gemini-3.5-flash-lite",
          queueApprovals: body.queueApprovals === true,
        });
        return jsonResponse({ ok: true, ...plan });
      }

      return jsonResponse({ error: `Not Found: ${method} ${path}` }, 404);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return jsonResponse({ ok: false, error: message }, 500);
    }
  }
}
