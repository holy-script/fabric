import type { SqlExecutor } from "./graph.js";

export type ProviderId =
  | "gemini_flash"
  | "gemini_flash_lite"
  | "groq"
  | "openrouter"
  | "workers_ai";

export type LlmMode = "background" | "interactive";

export interface WorkersAiBinding {
  run: (model: string, input: Record<string, unknown>) => Promise<any>;
}

export interface ProviderConfig {
  id: ProviderId;
  label: string;
  kind: "gemini" | "openai_compatible" | "workers_ai";
  model: string;
  endpoint: string;
  dailyRequestLimit: number;
  dailyTokenLimit: number;
  /** UTC hour at which the provider's daily quota rolls over (e.g. 8 for Gemini PT midnight, 0 for UTC midnight). */
  resetUtcHour: number;
  apiKey?: string;
}

export interface ProviderQuotaEnv {
  GEMINI_API_KEY?: string;
  FABRIC_GEMINI_MODEL?: string;
  GROQ_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  AI?: WorkersAiBinding;
}

export type ProviderQuotaRow = {
  provider_id: ProviderId;
  day_key: string;
  requests_used: number;
  tokens_used: number;
  daily_request_limit: number;
  daily_token_limit: number;
  cooldown_until: string | null;
  last_error: string | null;
  updated_at: string;
};

export interface ProviderQuotaStatus {
  providerId: ProviderId;
  label: string;
  model: string;
  configured: boolean;
  dayKey: string;
  requestsUsed: number;
  dailyRequestLimit: number;
  tokensUsed: number;
  dailyTokenLimit: number;
  requestUtilizationPct: number;
  tokenUtilizationPct: number;
  utilizationPct: number;
  targetBurnPct: number;
  backgroundHeadroomOpen: boolean;
  interactiveHeadroomOpen: boolean;
  inCooldown: boolean;
  cooldownUntil: string | null;
  lastError: string | null;
}

export interface QuotaSnapshot {
  generatedAt: string;
  targetBurnPct: number;
  configuredProviders: number;
  aggregateRequestsUsed: number;
  aggregateRequestLimit: number;
  aggregateTokensUsed: number;
  aggregateTokenLimit: number;
  aggregateBurnPct: number;
  providers: ProviderQuotaStatus[];
}

export interface WaterfallRequest {
  prompt: string;
  systemPrompt?: string;
  mode: LlmMode;
  maxOutputTokens?: number;
  temperature?: number;
  fetcher?: typeof fetch;
  now?: Date;
}

export interface WaterfallResult {
  ok: boolean;
  providerId?: ProviderId;
  model?: string;
  text: string;
  estimatedTokens: number;
  attemptedProviders: ProviderId[];
  error?: string;
}

export const BACKGROUND_BURN_RATIO = 0.8;
const DEFAULT_COOLDOWN_MINUTES = 15;

export function getDayKeyForResetHour(now: Date, resetUtcHour: number): string {
  const shifted = new Date(now.getTime() - resetUtcHour * 3_600_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function estimateTokenCount(text: string): number {
  const clean = text ?? "";
  if (!clean.length) return 0;
  return Math.max(1, Math.ceil(clean.length / 4));
}

export function buildProviderConfigs(env: ProviderQuotaEnv): ProviderConfig[] {
  const geminiKey = env.GEMINI_API_KEY?.trim() || undefined;
  const geminiModel = env.FABRIC_GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  const groqKey = env.GROQ_API_KEY?.trim() || undefined;
  const openrouterKey = env.OPENROUTER_API_KEY?.trim() || undefined;
  const hasWorkersAi = Boolean(env.AI && typeof env.AI.run === "function");

  return [
    {
      id: "gemini_flash",
      label: "Gemini 3.5 Flash-Lite",
      kind: "gemini",
      model: geminiModel,
      endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        geminiModel
      )}:generateContent`,
      dailyRequestLimit: 200,
      dailyTokenLimit: 250_000,
      resetUtcHour: 8, // 08:00 UTC / 13:30 IST (PT midnight)
      apiKey: geminiKey,
    },
    {
      id: "gemini_flash_lite",
      label: "Gemini 3.1 Flash-Lite",
      kind: "gemini",
      model: "gemini-3.1-flash-lite",
      endpoint:
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent",
      dailyRequestLimit: 1000,
      dailyTokenLimit: 500_000,
      resetUtcHour: 8,
      apiKey: geminiKey,
    },
    {
      id: "groq",
      label: "Groq Qwen 3.8 27B",
      kind: "openai_compatible",
      model: "qwen/qwen3.8-27b",
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
      dailyRequestLimit: 500,
      dailyTokenLimit: 200_000,
      resetUtcHour: 0,
      apiKey: groqKey,
    },
    {
      id: "openrouter",
      label: "OpenRouter Nemotron 3.5 (Free)",
      kind: "openai_compatible",
      model: "nvidia/nemotron-3.5-lightning:free",
      endpoint: "https://openrouter.ai/api/v1/chat/completions",
      dailyRequestLimit: 50,
      dailyTokenLimit: 100_000,
      resetUtcHour: 0,
      apiKey: openrouterKey,
    },
    {
      id: "workers_ai",
      label: "Cloudflare Workers AI (Llama 3.1 8B Fast)",
      kind: "workers_ai",
      model: "@cf/meta/llama-3.1-8b-instruct-fast",
      endpoint: "binding://AI",
      dailyRequestLimit: 150,
      dailyTokenLimit: 150_000,
      resetUtcHour: 0,
      apiKey: hasWorkersAi ? "binding" : undefined,
    },
  ];
}

export class LlmRouter {
  private readonly configs: ProviderConfig[];
  private readonly ai?: WorkersAiBinding;

  constructor(
    private readonly sql: SqlExecutor,
    env: ProviderQuotaEnv
  ) {
    this.configs = buildProviderConfigs(env);
    this.ai = env.AI;
  }

  initSchema(): void {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS provider_quotas (
        provider_id TEXT PRIMARY KEY,
        day_key TEXT NOT NULL,
        requests_used INTEGER DEFAULT 0,
        tokens_used INTEGER DEFAULT 0,
        daily_request_limit INTEGER NOT NULL,
        daily_token_limit INTEGER NOT NULL,
        cooldown_until TEXT,
        last_error TEXT,
        updated_at TEXT NOT NULL
      );
    `);
  }

  private getOrResetRow(cfg: ProviderConfig, now: Date): ProviderQuotaRow {
    const expectedDayKey = getDayKeyForResetHour(now, cfg.resetUtcHour);
    const nowIso = now.toISOString();
    const existing = this.sql.exec<ProviderQuotaRow>(
      `SELECT provider_id, day_key, requests_used, tokens_used,
              daily_request_limit, daily_token_limit, cooldown_until,
              last_error, updated_at
       FROM provider_quotas
       WHERE provider_id = ?`,
      cfg.id
    )[0];

    if (!existing) {
      this.sql.exec(
        `INSERT INTO provider_quotas (
          provider_id, day_key, requests_used, tokens_used,
          daily_request_limit, daily_token_limit, cooldown_until,
          last_error, updated_at
        ) VALUES (?, ?, 0, 0, ?, ?, NULL, NULL, ?)`,
        cfg.id,
        expectedDayKey,
        cfg.dailyRequestLimit,
        cfg.dailyTokenLimit,
        nowIso
      );
      return {
        provider_id: cfg.id,
        day_key: expectedDayKey,
        requests_used: 0,
        tokens_used: 0,
        daily_request_limit: cfg.dailyRequestLimit,
        daily_token_limit: cfg.dailyTokenLimit,
        cooldown_until: null,
        last_error: null,
        updated_at: nowIso,
      };
    }

    if (existing.day_key !== expectedDayKey) {
      this.sql.exec(
        `UPDATE provider_quotas
         SET day_key = ?, requests_used = 0, tokens_used = 0,
             daily_request_limit = ?, daily_token_limit = ?,
             cooldown_until = NULL, last_error = NULL, updated_at = ?
         WHERE provider_id = ?`,
        expectedDayKey,
        cfg.dailyRequestLimit,
        cfg.dailyTokenLimit,
        nowIso,
        cfg.id
      );
      return {
        ...existing,
        day_key: expectedDayKey,
        requests_used: 0,
        tokens_used: 0,
        daily_request_limit: cfg.dailyRequestLimit,
        daily_token_limit: cfg.dailyTokenLimit,
        cooldown_until: null,
        last_error: null,
        updated_at: nowIso,
      };
    }

    return existing;
  }

  private recordSuccess(
    cfg: ProviderConfig,
    tokensUsed: number,
    now: Date
  ): void {
    const row = this.getOrResetRow(cfg, now);
    this.sql.exec(
      `UPDATE provider_quotas
       SET requests_used = ?, tokens_used = ?, cooldown_until = NULL,
           last_error = NULL, updated_at = ?
       WHERE provider_id = ?`,
      row.requests_used + 1,
      row.tokens_used + Math.max(0, Math.round(tokensUsed)),
      now.toISOString(),
      cfg.id
    );
  }

  private recordFailure(
    cfg: ProviderConfig,
    error: string,
    setCooldown: boolean,
    now: Date,
    cooldownMinutes = DEFAULT_COOLDOWN_MINUTES
  ): void {
    this.getOrResetRow(cfg, now);
    const cooldownUntil = setCooldown
      ? new Date(now.getTime() + cooldownMinutes * 60_000).toISOString()
      : null;
    this.sql.exec(
      `UPDATE provider_quotas
       SET cooldown_until = ?, last_error = ?, updated_at = ?
       WHERE provider_id = ?`,
      cooldownUntil,
      error.slice(0, 240),
      now.toISOString(),
      cfg.id
    );
  }

  private isEligible(
    cfg: ProviderConfig,
    row: ProviderQuotaRow,
    mode: LlmMode,
    now: Date
  ): boolean {
    if (!cfg.apiKey) return false;
    if (row.cooldown_until) {
      const untilMs = Date.parse(row.cooldown_until);
      if (Number.isFinite(untilMs) && now.getTime() < untilMs) {
        return false;
      }
    }

    const reqCap =
      mode === "background"
        ? Math.floor(row.daily_request_limit * BACKGROUND_BURN_RATIO)
        : row.daily_request_limit;
    const tokCap =
      mode === "background"
        ? Math.floor(row.daily_token_limit * BACKGROUND_BURN_RATIO)
        : row.daily_token_limit;

    return row.requests_used < reqCap && row.tokens_used < tokCap;
  }

  getQuotaSnapshot(now = new Date()): QuotaSnapshot {
    let configuredProviders = 0;
    let aggregateRequestsUsed = 0;
    let aggregateRequestLimit = 0;
    let aggregateTokensUsed = 0;
    let aggregateTokenLimit = 0;

    const providers: ProviderQuotaStatus[] = this.configs.map((cfg) => {
      const row = this.getOrResetRow(cfg, now);
      const configured = Boolean(cfg.apiKey);
      const inCooldown = Boolean(
        row.cooldown_until &&
          Number.isFinite(Date.parse(row.cooldown_until)) &&
          now.getTime() < Date.parse(row.cooldown_until)
      );

      const reqPct =
        row.daily_request_limit > 0
          ? Math.min(
              100,
              Math.round((row.requests_used / row.daily_request_limit) * 100)
            )
          : 0;
      const tokPct =
        row.daily_token_limit > 0
          ? Math.min(
              100,
              Math.round((row.tokens_used / row.daily_token_limit) * 100)
            )
          : 0;
      const utilizationPct = Math.max(reqPct, tokPct);

      if (configured) {
        configuredProviders += 1;
        aggregateRequestsUsed += row.requests_used;
        aggregateRequestLimit += row.daily_request_limit;
        aggregateTokensUsed += row.tokens_used;
        aggregateTokenLimit += row.daily_token_limit;
      }

      return {
        providerId: cfg.id,
        label: cfg.label,
        model: cfg.model,
        configured,
        dayKey: row.day_key,
        requestsUsed: row.requests_used,
        dailyRequestLimit: row.daily_request_limit,
        tokensUsed: row.tokens_used,
        dailyTokenLimit: row.daily_token_limit,
        requestUtilizationPct: reqPct,
        tokenUtilizationPct: tokPct,
        utilizationPct,
        targetBurnPct: Math.round(BACKGROUND_BURN_RATIO * 100),
        backgroundHeadroomOpen: this.isEligible(cfg, row, "background", now),
        interactiveHeadroomOpen: this.isEligible(cfg, row, "interactive", now),
        inCooldown,
        cooldownUntil: inCooldown ? row.cooldown_until : null,
        lastError: row.last_error,
      };
    });

    const aggReqPct =
      aggregateRequestLimit > 0
        ? Math.round((aggregateRequestsUsed / aggregateRequestLimit) * 100)
        : 0;
    const aggTokPct =
      aggregateTokenLimit > 0
        ? Math.round((aggregateTokensUsed / aggregateTokenLimit) * 100)
        : 0;

    return {
      generatedAt: now.toISOString(),
      targetBurnPct: Math.round(BACKGROUND_BURN_RATIO * 100),
      configuredProviders,
      aggregateRequestsUsed,
      aggregateRequestLimit,
      aggregateTokensUsed,
      aggregateTokenLimit,
      aggregateBurnPct: Math.min(100, Math.max(aggReqPct, aggTokPct)),
      providers,
    };
  }

  async generateWithWaterfall(req: WaterfallRequest): Promise<WaterfallResult> {
    const now = req.now ?? new Date();
    const fetcher = req.fetcher ?? globalThis.fetch;
    const attemptedProviders: ProviderId[] = [];
    const errors: string[] = [];

    for (const cfg of this.configs) {
      const row = this.getOrResetRow(cfg, now);
      if (!this.isEligible(cfg, row, req.mode, now)) {
        continue;
      }

      attemptedProviders.push(cfg.id);

      try {
        const callRes =
          cfg.kind === "gemini"
            ? await this.callGemini(cfg, req, fetcher)
            : cfg.kind === "workers_ai"
              ? await this.callWorkersAi(cfg, req)
              : await this.callOpenAiCompatible(cfg, req, fetcher);

        if (!callRes.ok) {
          const retryableCooldown =
            callRes.status === 429 ||
            (typeof callRes.status === "number" && callRes.status >= 500);
          this.recordFailure(
            cfg,
            callRes.error ?? `HTTP ${callRes.status}`,
            retryableCooldown,
            now
          );
          errors.push(`${cfg.id}: ${callRes.error ?? `HTTP ${callRes.status}`}`);
          continue;
        }

        const totalTokens =
          callRes.totalTokens ??
          estimateTokenCount(
            `${req.systemPrompt ?? ""}\n${req.prompt}\n${callRes.text}`
          );
        this.recordSuccess(cfg, totalTokens, now);
        return {
          ok: true,
          providerId: cfg.id,
          model: cfg.model,
          text: callRes.text,
          estimatedTokens: totalTokens,
          attemptedProviders,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.recordFailure(cfg, message, true, now);
        errors.push(`${cfg.id}: ${message}`);
      }
    }

    return {
      ok: false,
      text: "",
      estimatedTokens: 0,
      attemptedProviders,
      error:
        attemptedProviders.length === 0
          ? `No eligible LLM providers available for mode='${req.mode}' (either unconfigured, in cooldown, or at quota cap)`
          : `All attempted providers failed: ${errors.join(" | ")}`,
    };
  }

  private async callGemini(
    cfg: ProviderConfig,
    req: WaterfallRequest,
    fetcher: typeof fetch
  ): Promise<{ ok: boolean; status?: number; text: string; totalTokens?: number; error?: string }> {
    const endpoint = `${cfg.endpoint}?key=${encodeURIComponent(cfg.apiKey!)}`;
    const body: Record<string, unknown> = {
      contents: [{ parts: [{ text: req.prompt }] }],
      generationConfig: {
        temperature: req.temperature ?? 0.35,
        maxOutputTokens: req.maxOutputTokens ?? 1200,
      },
    };
    if (req.systemPrompt) {
      body.systemInstruction = { parts: [{ text: req.systemPrompt }] };
    }

    const resp = await fetcher(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        text: "",
        error: `Gemini HTTP ${resp.status}`,
      };
    }

    const data = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { totalTokenCount?: number };
    };
    const text =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("")
        .trim() ?? "";

    if (!text) {
      return { ok: false, status: 502, text: "", error: "Empty Gemini response" };
    }

    return {
      ok: true,
      status: resp.status,
      text,
      totalTokens: data.usageMetadata?.totalTokenCount,
    };
  }

  private async callOpenAiCompatible(
    cfg: ProviderConfig,
    req: WaterfallRequest,
    fetcher: typeof fetch
  ): Promise<{ ok: boolean; status?: number; text: string; totalTokens?: number; error?: string }> {
    const messages: Array<{ role: string; content: string }> = [];
    if (req.systemPrompt) {
      messages.push({ role: "system", content: req.systemPrompt });
    }
    messages.push({ role: "user", content: req.prompt });

    const resp = await fetcher(cfg.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey!}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature: req.temperature ?? 0.35,
        max_tokens: req.maxOutputTokens ?? 1200,
      }),
    });

    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        text: "",
        error: `${cfg.id} HTTP ${resp.status}`,
      };
    }

    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { total_tokens?: number };
    };
    const text = data.choices?.[0]?.message?.content?.trim() ?? "";

    if (!text) {
      return { ok: false, status: 502, text: "", error: `Empty ${cfg.id} response` };
    }

    return {
      ok: true,
      status: resp.status,
      text,
      totalTokens: data.usage?.total_tokens,
    };
  }

  private async callWorkersAi(
    cfg: ProviderConfig,
    req: WaterfallRequest
  ): Promise<{ ok: boolean; status?: number; text: string; totalTokens?: number; error?: string }> {
    if (!this.ai || typeof this.ai.run !== "function") {
      return { ok: false, status: 503, text: "", error: "Workers AI binding unavailable" };
    }

    const messages: Array<{ role: string; content: string }> = [];
    if (req.systemPrompt) {
      messages.push({ role: "system", content: req.systemPrompt });
    }
    messages.push({ role: "user", content: req.prompt });

    const res = await this.ai.run(cfg.model, {
      messages,
      max_tokens: req.maxOutputTokens ?? 1200,
      temperature: req.temperature ?? 0.35,
    });

    const text =
      typeof res === "string"
        ? res.trim()
        : typeof res?.response === "string"
          ? res.response.trim()
          : typeof res?.choices?.[0]?.message?.content === "string"
            ? res.choices[0].message.content.trim()
            : "";

    if (!text) {
      return { ok: false, status: 502, text: "", error: "Empty workers_ai response" };
    }

    const totalTokens =
      typeof res?.usage?.total_tokens === "number"
        ? res.usage.total_tokens
        : undefined;

    return {
      ok: true,
      status: 200,
      text,
      totalTokens,
    };
  }
}
