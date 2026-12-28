export interface CloudVoiceEnv {
  AI?: { run: (model: string, input: Record<string, unknown>) => Promise<any> };
  GEMINI_API_KEY?: string;
}

export interface CloudSpeechResult {
  ok: boolean;
  audioBytes?: Uint8Array;
  mimeType?: string;
  filename?: string;
  provider?: string;
  error?: string;
}

/**
 * Strips HTML tags, Markdown syntax, URLs, slash commands, UI button boilerplate,
 * UUIDs/hashes, and excess symbols into natural spoken prose capped cleanly at a
 * sentence boundary (maxChars = 1400).
 */
export function prepareSpokenBriefingScript(rawText: string, maxChars = 1400): string {
  const cleaned = String(rawText || "")
    .replace(/```[\s\S]*?```/g, " Code omitted. ")
    .replace(/<br\s*\/?>/gi, ". ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/&amp;/g, "and")
    .replace(/&lt;/g, "less than")
    .replace(/&gt;/g, "greater than")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    // Strip UUIDs and long hex hashes
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "")
    .replace(/\bID:[ \t]*[A-Za-z0-9_-]{6,}\b/gi, "")
    // Strip slash commands like /quests, /voice
    .replace(/(^|[\s(])\/[a-z][a-z0-9_-]*/gi, "$1")
    // Remove button/UI boilerplate sentences (line-bounded so adjacent prose is never swallowed)
    .replace(/[^.!?\n]*\b(?:tap|use the buttons|click the button|press the button)\b[^.!?\n]*[.!?]?/gi, " ")
    .replace(/[*_~#]+/g, "")
    .replace(/━+/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s+([.,!?])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length <= maxChars) return cleaned;
  const sliced = cleaned.slice(0, maxChars - 35);
  const lastSentenceEnd = Math.max(
    sliced.lastIndexOf("."),
    sliced.lastIndexOf("!"),
    sliced.lastIndexOf("?")
  );
  if (lastSentenceEnd > maxChars * 0.45) {
    return sliced.slice(0, lastSentenceEnd + 1).trim();
  }
  const lastSpace = sliced.lastIndexOf(" ");
  const safeCut = lastSpace > maxChars * 0.45 ? sliced.slice(0, lastSpace) : sliced;
  return `${safeCut.trimEnd()}.`;
}

/**
 * Uses Gemini (fast 4s timeout) to rewrite a raw report into a calm, intelligent
 * 45–75 second spoken Digital Twin briefing for Palash. Gracefully falls back to
 * `prepareSpokenBriefingScript` if the LLM is unavailable or times out.
 */
export async function synthesizeIntelligentSpokenScript(
  rawReport: string,
  options: {
    geminiApiKey?: string;
    model?: string;
    fetcher?: typeof fetch;
    maxChars?: number;
  } = {}
): Promise<{ script: string; source: "gemini" | "fallback" }> {
  const maxChars = options.maxChars ?? 1400;
  const sanitizedInput = prepareSpokenBriefingScript(rawReport, 3500);
  const apiKey = options.geminiApiKey?.trim();
  if (!apiKey || !sanitizedInput) {
    return { script: prepareSpokenBriefingScript(rawReport, maxChars), source: "fallback" };
  }

  const fetcher = options.fetcher ?? globalThis.fetch;
  const model = options.model ?? "gemini-3.5-flash-lite";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const prompt = [
    "You are Palash's calm, intelligent Chief-of-Staff Digital Twin.",
    "Rewrite the following report into a natural, unhurried 45 to 75 second spoken voice briefing addressed directly to Palash.",
    "STRICT RULES:",
    "- Synthesize key takeaways and highlight ONE clear priority for today.",
    "- Use warm, conversational cadence with natural sentence breaks.",
    "- STRICTLY OMIT slash commands (like /quests or /voice), UI button instructions (like 'Tap Approve' or 'Use the buttons'), URLs, raw markdown, IDs, code slugs, or robotic list recitation.",
    "- Return ONLY the plain spoken script, no headings or stage directions.",
    "",
    "REPORT:",
    sanitizedInput,
  ].join("\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);

  try {
    const resp = await fetcher(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.5, maxOutputTokens: 350 },
      }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      return { script: prepareSpokenBriefingScript(rawReport, maxChars), source: "fallback" };
    }
    const data = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const llmText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
    if (!llmText) {
      return { script: prepareSpokenBriefingScript(rawReport, maxChars), source: "fallback" };
    }
    return {
      script: prepareSpokenBriefingScript(llmText, maxChars),
      source: "gemini",
    };
  } catch {
    return { script: prepareSpokenBriefingScript(rawReport, maxChars), source: "fallback" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Wraps raw 16-bit signed linear PCM audio bytes in a standard RIFF/WAV header.
 */
export function pcmToWav(
  pcmBytes: Uint8Array,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16
): Uint8Array {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const wav = new Uint8Array(44 + pcmBytes.length);
  const view = new DataView(wav.buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) wav[offset + i] = s.charCodeAt(i);
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + pcmBytes.length, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, "data");
  view.setUint32(40, pcmBytes.length, true);
  wav.set(pcmBytes, 44);
  return wav;
}

async function toUint8Array(raw: any): Promise<Uint8Array | null> {
  if (!raw) return null;
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  if (typeof raw?.getReader === "function") {
    const reader = raw.getReader() as ReadableStreamDefaultReader<Uint8Array>;
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
        chunks.push(chunk);
        total += chunk.length;
      }
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    return merged;
  }
  if (typeof raw?.audio === "string") {
    const bin = atob(raw.audio);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  if (raw?.response && typeof raw.response !== "string") {
    return await toUint8Array(raw.response);
  }
  return null;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function synthesizeViaGeminiTts(
  text: string,
  apiKey: string,
  fetcher: typeof fetch
): Promise<CloudSpeechResult> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;
  const resp = await fetcher(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: "Charon" },
          },
        },
      },
    }),
  });
  if (!resp.ok) {
    return { ok: false, error: `Gemini TTS HTTP ${resp.status}` };
  }
  const data = (await resp.json()) as any;
  const inline = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
  if (!inline?.data) {
    return { ok: false, error: "Gemini TTS returned no inlineData audio" };
  }
  const rawBytes = base64ToUint8Array(inline.data);
  const mime = String(inline.mimeType || "audio/L16;rate=24000");
  if (mime.toLowerCase().includes("pcm") || mime.toLowerCase().includes("l16")) {
    const rateMatch = mime.match(/rate=(\d+)/i);
    const rate = rateMatch ? Number(rateMatch[1]) : 24000;
    return {
      ok: true,
      audioBytes: pcmToWav(rawBytes, rate),
      mimeType: "audio/wav",
      filename: "fabric_briefing.wav",
      provider: "gemini-tts",
    };
  }
  const ext = mime.includes("ogg") ? "ogg" : mime.includes("wav") ? "wav" : "mp3";
  return {
    ok: true,
    audioBytes: rawBytes,
    mimeType: mime,
    filename: `fabric_briefing.${ext}`,
    provider: "gemini-tts",
  };
}

/**
 * Synthesizes spoken briefing audio on Cloudflare Cloud Brain:
 * 1. Primary: Cloudflare Workers AI `@cf/deepgram/aura-1`
 * 2. Fallback 1: Cloudflare Workers AI `@cf/deepgram/aura-2-en`
 * 3. Fallback 2: Gemini TTS REST (`gemini-2.5-flash-preview-tts`)
 */
export async function synthesizeSpeechCloud(params: {
  text: string;
  env: CloudVoiceEnv;
  speaker?: string;
  fetcher?: typeof fetch;
}): Promise<CloudSpeechResult> {
  const script = prepareSpokenBriefingScript(params.text);
  if (!script || script.length < 2) {
    return { ok: false, error: "Briefing script too short for speech synthesis" };
  }

  const speaker = params.speaker?.trim() || "orion";
  const fetcher = params.fetcher ?? globalThis.fetch;
  const errors: string[] = [];

  // Primary & Fallback 1: Cloudflare Workers AI Deepgram Aura
  if (params.env.AI && typeof params.env.AI.run === "function") {
    const models: Array<{ model: string; provider: string }> = [
      { model: "@cf/deepgram/aura-1", provider: "deepgram-aura-1" },
      { model: "@cf/deepgram/aura-2-en", provider: "deepgram-aura-2-en" },
    ];
    for (const candidate of models) {
      try {
        const output = await params.env.AI.run(candidate.model, {
          text: script,
          speaker,
        });
        const audioBytes = await toUint8Array(output);
        if (audioBytes && audioBytes.length > 0) {
          return {
            ok: true,
            audioBytes,
            mimeType: "audio/mpeg",
            filename: "fabric_briefing.mp3",
            provider: candidate.provider,
          };
        }
        errors.push(`${candidate.provider}: empty audio output`);
      } catch (err) {
        errors.push(
          `${candidate.provider}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  } else {
    errors.push("workers_ai: binding unavailable");
  }

  // Fallback 2: Gemini TTS REST
  if (params.env.GEMINI_API_KEY?.trim()) {
    try {
      const gemRes = await synthesizeViaGeminiTts(
        script,
        params.env.GEMINI_API_KEY.trim(),
        fetcher
      );
      if (gemRes.ok) return gemRes;
      errors.push(`gemini-tts: ${gemRes.error || "failed"}`);
    } catch (err) {
      errors.push(`gemini-tts: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else {
    errors.push("gemini-tts: unconfigured");
  }

  return {
    ok: false,
    error: `All cloud TTS providers failed (${errors.join("; ")})`,
  };
}
