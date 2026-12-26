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
import { evaluateOodaTick, runOptionalCronWatchdog, type OodaDecision } from "./ooda.js";
import { fetchCalendarSnapshot, type CalendarSnapshot } from "./calendar.js";
import {
  buildInlineKeyboardForDecision,
  sendTelegramHtmlCard,
  synthesizeOodaCard,
  type TelegramInlineKeyboard,
} from "./telegram.js";

export interface FabricBrainEnv extends Cloudflare.Env {
  FABRIC_BRAIN: DurableObjectNamespace<FabricBrainAgent>;
  TIMEZONE?: string;
  QUIET_HOURS?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_USER_ID?: string;
  FABRIC_API_SECRET?: string;
  GEMINI_API_KEY?: string;
  FABRIC_GEMINI_MODEL?: string;
  GOOGLE_CALENDAR_ICS_URL?: string;
  FABRIC_VERCEL_URL?: string;
  ENABLE_CRON_WATCHDOG?: string;
}

export interface FabricBrainState {
  lastNudgeAt: string | null;
  busyUntil: string | null;
  lastOodaAction: string | null;
  lastOodaAt: string | null;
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
  };

  private _graph?: PropertyGraph;
  private _workspace?: Workspace;

  protected get graph(): PropertyGraph {
    if (!this._graph) {
      const executor: SqlExecutor = {
        exec: <T extends Record<string, unknown>>(
          query: string,
          ...params: SqlValue[]
        ): T[] => {
          return this.ctx.storage.sql
            .exec<Record<string, SqlStorageValue>>(query, ...params)
            .toArray() as unknown as T[];
        },
      };
      this._graph = new PropertyGraph(executor);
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

  async onStart(): Promise<void> {
    this.graph.initSchema();
    await this.ensureWorkspaceSeeded();
    // 15-minute OODA loop alarm (900 seconds, idempotent across DO restarts)
    await this.scheduleEvery(900, "runOodaAlarm");
  }

  async ensureWorkspaceSeeded(): Promise<void> {
    try {
      await this.workspace.fs.mkdir("/sops", { recursive: true });
      await this.seedFileIfMissing("/constitution.md", DEFAULT_CONSTITUTION);
      await this.seedFileIfMissing("/sops/ooda.md", DEFAULT_OODA_SOP);
    } catch {
      // Workspace initialization is non-fatal for graph/OODA operations
    }
  }

  private async seedFileIfMissing(
    path: string,
    content: string
  ): Promise<void> {
    try {
      await this.workspace.fs.stat(path);
    } catch {
      await this.workspace.fs.writeFile(path, content);
    }
  }

  async readWorkspaceFile(path: string): Promise<string> {
    return await this.workspace.fs.readFile(path, "utf8");
  }

  async writeWorkspaceFile(path: string, content: string): Promise<void> {
    const slashIdx = path.lastIndexOf("/");
    if (slashIdx > 0) {
      const dir = path.slice(0, slashIdx);
      await this.workspace.fs.mkdir(dir, { recursive: true });
    }
    await this.workspace.fs.writeFile(path, content);
  }

  async listWorkspaceFiles(prefix = "/"): Promise<string[]> {
    return await this.workspace.fs.ls(prefix);
  }

  async runOodaAlarm(): Promise<void> {
    await this.executeOodaTick({ dryRun: false });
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
        model: this.env.FABRIC_GEMINI_MODEL ?? "gemini-2.5-flash",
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
        const results = this.graph.traverseNeighbors(
          startId,
          Number.isFinite(depth) && depth > 0 ? depth : 2,
          direction
        );
        return jsonResponse({ ok: true, count: results.length, results });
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
          body.weight ?? 1.0
        );
        return jsonResponse({ ok: true, edge }, 201);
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
        const files = await this.listWorkspaceFiles(prefix);
        return jsonResponse({ ok: true, files });
      }

      if (method === "GET" && path === "/workspace/file") {
        const filePath = url.searchParams.get("path");
        if (!filePath) {
          return jsonResponse({ error: "Missing 'path' query parameter" }, 400);
        }
        const content = await this.readWorkspaceFile(filePath);
        return jsonResponse({ ok: true, path: filePath, content });
      }

      if (method === "PUT" && path === "/workspace/file") {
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
        await this.writeWorkspaceFile(body.path, body.content);
        return jsonResponse({ ok: true, path: body.path });
      }

      return jsonResponse({ error: `Not Found: ${method} ${path}` }, 404);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return jsonResponse({ ok: false, error: message }, 500);
    }
  }
}
