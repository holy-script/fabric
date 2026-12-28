import type { OodaDecision } from "./ooda.js";

export interface TelegramInlineButton {
  text: string;
  callback_data: string;
  style?: "primary" | "success" | "danger";
}

export interface TelegramInlineKeyboard {
  inline_keyboard: TelegramInlineButton[][];
}

export interface SynthesizedCard {
  source: "gemini" | "template";
  html: string;
}

export function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function clampBlockquoteLines(html: string, maxLines = 2): string {
  return html.replace(/<blockquote>([\s\S]*?)<\/blockquote>/gi, (_m, inner) => {
    const lines = String(inner)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, maxLines);
    return `<blockquote>${lines.join("\n")}</blockquote>`;
  });
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

export function buildInlineKeyboardForDecision(
  decision: OodaDecision
): TelegramInlineKeyboard {
  if (decision.action === "state_probe") {
    return {
      inline_keyboard: [
        [
          { text: "Locked in", callback_data: "probe:locked_in", style: "success" },
          { text: "Drained", callback_data: "probe:drained" },
        ],
        [
          { text: "Drifting", callback_data: "probe:drifting" },
          { text: "Offline", callback_data: "probe:offline" },
        ],
      ],
    };
  }

  const rawId = decision.targetNode?.id || "spark";
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || "spark";

  return {
    inline_keyboard: [
      [
        { text: "Done", callback_data: `cp:done:${safeId}`, style: "success" },
        { text: "Coast", callback_data: `cp:coast:${safeId}` },
      ],
      [
        { text: "Swap", callback_data: `cp:swap:${safeId}`, style: "primary" },
        { text: "Wildcard", callback_data: `cp:wild:${safeId}` },
      ],
      [
        { text: "Busy 2h", callback_data: `cp:busy:2h:${safeId}` },
      ],
    ],
  };
}

function buildTemplateHtml(
  decision: OodaDecision,
  calendarSummary?: string
): string {
  if (decision.action === "state_probe") {
    const calLine = calendarSummary ? `\n${escapeHtml(calendarSummary)}` : "";
    return [
      `<b>3s State Probe</b>`,
      `<blockquote>Tap your current bandwidth so Fabric stays calibrated.${calLine}</blockquote>`,
    ].join("\n");
  }

  const title = escapeHtml(decision.targetNode?.title || "Active Thread");
  const atom = escapeHtml(
    decision.targetNode?.next_atom || "Pick one 5-minute frictionless move."
  );
  const heading =
    decision.action === "transition_nudge"
      ? "Clear Window Transition"
      : "Gentle Spark (No Pressure)";
  const calLine = calendarSummary ? ` · ${escapeHtml(calendarSummary)}` : "";

  return [
    `<b>${heading}</b> — <code>${title}</code>${calLine}`,
    `<blockquote>Next atom: ${atom}</blockquote>`,
  ].join("\n");
}

export async function synthesizeOodaCard(params: {
  decision: OodaDecision;
  constitution: string;
  calendarSummary?: string;
  geminiApiKey?: string;
  model?: string;
  fetcher?: typeof fetch;
}): Promise<SynthesizedCard> {
  const { decision, constitution, calendarSummary, geminiApiKey } = params;
  if (!geminiApiKey || !geminiApiKey.trim()) {
    return {
      source: "template",
      html: buildTemplateHtml(decision, calendarSummary),
    };
  }

  const fetcher = params.fetcher ?? globalThis.fetch;
  const model = params.model ?? "gemini-3.5-flash-lite";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(geminiApiKey.trim())}`;

  const prompt = [
    "You are Fabric OS Cloud Brain composing a concise Telegram HTML card.",
    "STRICT RULES:",
    "- Use ONLY Telegram HTML tags: <b>, <i>, <code>, <blockquote>.",
    "- Keep <blockquote> to MAX 2 short lines.",
    "- Zero guilt, zero lecture, under 320 characters total.",
    "",
    `Constitution excerpt:\n${constitution.slice(0, 1200)}`,
    "",
    `Action: ${decision.action}`,
    `Reason: ${decision.reason}`,
    `Target node: ${decision.targetNode?.title ?? "None"}`,
    `Next atom: ${decision.targetNode?.next_atom ?? "None"}`,
    `Calendar: ${calendarSummary ?? "Unavailable"}`,
    "",
    "Return ONLY the raw Telegram HTML message.",
  ].join("\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const resp = await fetcher(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 200 },
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      return {
        source: "template",
        html: buildTemplateHtml(decision, calendarSummary),
      };
    }

    const data = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = (data.candidates?.[0]?.content?.parts?.[0]?.text || "")
      .trim()
      .replace(/^```html\s*/i, "")
      .replace(/```$/i, "")
      .trim();

    if (!rawText) {
      return {
        source: "template",
        html: buildTemplateHtml(decision, calendarSummary),
      };
    }

    return {
      source: "gemini",
      html: clampBlockquoteLines(rawText, 2),
    };
  } catch {
    return {
      source: "template",
      html: buildTemplateHtml(decision, calendarSummary),
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildApprovalInlineKeyboard(
  approvalId: string
): TelegramInlineKeyboard {
  const safeId = approvalId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
  return {
    inline_keyboard: [
      [
        {
          text: "✅ Approve",
          callback_data: `cp:approve:${safeId}`,
          style: "success",
        },
        {
          text: "❌ Reject",
          callback_data: `cp:reject:${safeId}`,
          style: "danger",
        },
      ],
    ],
  };
}

export function buildApprovalCardHtml(params: {
  id: string;
  actionType: string;
  title: string;
  summary: string;
}): string {
  return [
    `<b>Approval Required</b> · <code>${escapeHtml(params.actionType)}</code>`,
    `<b>${escapeHtml(params.title)}</b>`,
    `<blockquote>${escapeHtml(params.summary)}</blockquote>`,
    `ID: <code>${escapeHtml(params.id)}</code>`,
  ].join("\n");
}

function stripKeyboardStyles(kb: TelegramInlineKeyboard): TelegramInlineKeyboard {
  return {
    inline_keyboard: kb.inline_keyboard.map((row) =>
      row.map(({ style: _ignored, ...rest }) => rest)
    ),
  };
}

export async function sendTelegramHtmlCard(params: {
  botToken: string;
  chatId: string;
  html: string;
  inlineKeyboard?: TelegramInlineKeyboard;
  fetcher?: typeof fetch;
}): Promise<{
  sent: boolean;
  mode?: "html" | "html_no_style" | "plain_text";
  error?: string;
}> {
  const fetcher = params.fetcher ?? globalThis.fetch;
  const url = `https://api.telegram.org/bot${params.botToken}/sendMessage`;

  const post = async (body: Record<string, unknown>) =>
    fetcher(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  try {
    // Attempt 1: HTML + Bot API 9.4 styled buttons
    const r1 = await post({
      chat_id: params.chatId,
      text: params.html,
      parse_mode: "HTML",
      ...(params.inlineKeyboard ? { reply_markup: params.inlineKeyboard } : {}),
    });
    if (r1.ok) return { sent: true, mode: "html" };

    // Attempt 2: HTTP 400 retry stripping button style while preserving HTML
    if (r1.status === 400 && params.inlineKeyboard) {
      const r2 = await post({
        chat_id: params.chatId,
        text: params.html,
        parse_mode: "HTML",
        reply_markup: stripKeyboardStyles(params.inlineKeyboard),
      });
      if (r2.ok) return { sent: true, mode: "html_no_style" };

      if (r2.status === 400) {
        const r3 = await post({
          chat_id: params.chatId,
          text: stripHtmlTags(params.html),
          reply_markup: stripKeyboardStyles(params.inlineKeyboard),
        });
        if (r3.ok) return { sent: true, mode: "plain_text" };
        return { sent: false, error: `Telegram HTTP ${r3.status}` };
      }
      return { sent: false, error: `Telegram HTTP ${r2.status}` };
    }

    // Attempt 3: HTML-only 400 -> plain text
    if (r1.status === 400) {
      const r3 = await post({
        chat_id: params.chatId,
        text: stripHtmlTags(params.html),
        ...(params.inlineKeyboard
          ? { reply_markup: stripKeyboardStyles(params.inlineKeyboard) }
          : {}),
      });
      if (r3.ok) return { sent: true, mode: "plain_text" };
      return { sent: false, error: `Telegram HTTP ${r3.status}` };
    }

    return { sent: false, error: `Telegram HTTP ${r1.status}` };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function sendTelegramVoiceNote(params: {
  botToken: string;
  chatId: string;
  audioBytes: Uint8Array;
  filename?: string;
  mimeType?: string;
  caption?: string;
  inlineKeyboard?: TelegramInlineKeyboard;
  fetcher?: typeof fetch;
}): Promise<{
  sent: boolean;
  method?: "sendVoice" | "sendAudio";
  error?: string;
}> {
  const fetcher = params.fetcher ?? globalThis.fetch;
  const filename = params.filename || "fabric_briefing.mp3";
  const mimeType = params.mimeType || "audio/mpeg";

  const upload = async (endpoint: "sendVoice" | "sendAudio", fieldName: "voice" | "audio") => {
    const form = new FormData();
    form.append("chat_id", params.chatId);
    const ab = params.audioBytes.buffer.slice(
      params.audioBytes.byteOffset,
      params.audioBytes.byteOffset + params.audioBytes.byteLength
    ) as ArrayBuffer;
    const blob = new Blob([ab], { type: mimeType });
    form.append(fieldName, blob, filename);
    if (params.caption) {
      form.append("caption", params.caption.slice(0, 1024));
      form.append("parse_mode", "HTML");
    }
    if (params.inlineKeyboard) {
      form.append("reply_markup", JSON.stringify(params.inlineKeyboard));
    }
    return fetcher(`https://api.telegram.org/bot${params.botToken}/${endpoint}`, {
      method: "POST",
      body: form,
    });
  };

  try {
    const r1 = await upload("sendVoice", "voice");
    if (r1.ok) return { sent: true, method: "sendVoice" };

    // Fallback to sendAudio if Telegram rejects codec/container on sendVoice
    const r2 = await upload("sendAudio", "audio");
    if (r2.ok) return { sent: true, method: "sendAudio" };

    return { sent: false, error: `Telegram voice/audio failed (HTTP ${r1.status}/${r2.status})` };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : String(err) };
  }
}
