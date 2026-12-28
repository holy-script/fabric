import fs from "fs";
import path from "path";
import os from "os";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { config } from "../config/env.js";
import { synthesizeCloudVoice, type CloudBridgeOptions } from "./cloud-bridge.js";

const TEMP_TTS_DIR = path.resolve(os.tmpdir(), "fabric_tts");
if (!fs.existsSync(TEMP_TTS_DIR)) {
  fs.mkdirSync(TEMP_TTS_DIR, { recursive: true });
}

export type SupportedVoice =
  | "en-US-ChristopherNeural" // Deep, grounded, philosophical
  | "en-US-GuyNeural"         // Conversational, direct, energetic
  | "en-IN-PrabhatNeural"     // Indian English, articulate, crisp
  | "en-US-JennyNeural";      // Warm, natural, balanced

export const DEFAULT_VOICE: SupportedVoice = "en-US-ChristopherNeural";

/**
 * Strips Telegram markdown/HTML symbols, code blocks, emojis, raw URLs, slash commands,
 * UI button boilerplate, and UUIDs/hashes so TTS reads naturally.
 */
export function cleanTextForSpeech(raw: string): string {
  return String(raw || "")
    // Remove code blocks
    .replace(/```[\s\S]*?```/g, " Code omitted. ")
    .replace(/<br\s*\/?>/gi, ". ")
    .replace(/<[^>]+>/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    // Remove Markdown links [text](url) -> text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    // Remove standalone URLs
    .replace(/https?:\/\/\S+/g, "")
    // Decode common HTML entities
    .replace(/&amp;/g, "and")
    .replace(/&lt;/g, "less than")
    .replace(/&gt;/g, "greater than")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    // Strip UUIDs and ID strings
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "")
    .replace(/\bID:[ \t]*[A-Za-z0-9_-]{6,}\b/gi, "")
    // Strip slash commands (/quests, /voice, etc.)
    .replace(/(^|[\s(])\/[a-z][a-z0-9_-]*/gi, "$1")
    // Strip UI button boilerplate sentences (line-bounded)
    .replace(/[^.!?\n]*\b(?:tap|use the buttons|click the button|press the button)\b[^.!?\n]*[.!?]?/gi, " ")
    // Remove bold/italic/strikethrough markers
    .replace(/[*_~]/g, "")
    // Remove header symbols and dividers
    .replace(/^[#>-]+\s*/gm, "")
    .replace(/━+/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    // Clean punctuation spacing and collapse excess whitespace
    .replace(/\s+([.,!?])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function capAtSentenceBoundary(text: string, maxChars = 1400): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  const sliced = trimmed.slice(0, maxChars - 30);
  const lastEnd = Math.max(
    sliced.lastIndexOf("."),
    sliced.lastIndexOf("!"),
    sliced.lastIndexOf("?")
  );
  if (lastEnd > maxChars * 0.45) {
    return sliced.slice(0, lastEnd + 1).trim();
  }
  const lastSpace = sliced.lastIndexOf(" ");
  const safeCut = lastSpace > maxChars * 0.45 ? sliced.slice(0, lastSpace) : sliced;
  return `${safeCut.trimEnd()}.`;
}

/**
 * Uses Gemini (fast 4s timeout) to rewrite a raw report into a calm, intelligent
 * 45–75 second spoken Digital Twin briefing for Palash. Gracefully falls back to
 * `cleanTextForSpeech` capped cleanly at a sentence boundary when unavailable.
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
  const sanitized = cleanTextForSpeech(rawReport);
  const apiKey = (options.geminiApiKey ?? config.geminiApiKey ?? "").trim();
  if (!apiKey || !sanitized) {
    return { script: capAtSentenceBoundary(sanitized, maxChars), source: "fallback" };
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
    capAtSentenceBoundary(sanitized, 3500),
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
      return { script: capAtSentenceBoundary(sanitized, maxChars), source: "fallback" };
    }
    const data = (await resp.json()) as any;
    const llmText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
    if (!llmText) {
      return { script: capAtSentenceBoundary(sanitized, maxChars), source: "fallback" };
    }
    return {
      script: capAtSentenceBoundary(cleanTextForSpeech(llmText), maxChars),
      source: "gemini",
    };
  } catch {
    return { script: capAtSentenceBoundary(sanitized, maxChars), source: "fallback" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Wraps raw 16-bit signed linear PCM audio in a standard RIFF/WAV header.
 */
export function pcmToWavBuffer(
  pcm: Buffer,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16
): Buffer {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export interface SpokenBriefingAudioResult {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  provider: string;
}

export interface SpokenBriefingOptions {
  speaker?: string;
  voice?: SupportedVoice;
  geminiApiKey?: string;
  fetcher?: typeof fetch;
  cloudBridgeOptions?: CloudBridgeOptions;
  edgeSynthesizer?: (text: string, voice: SupportedVoice) => Promise<Buffer>;
}

async function synthesizeWithGeminiTts(
  text: string,
  apiKey: string,
  fetcher: typeof fetch = globalThis.fetch
): Promise<SpokenBriefingAudioResult> {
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
    signal: AbortSignal.timeout(15000),
  });
  if (!resp.ok) {
    throw new Error(`Gemini TTS HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as any;
  const inline = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
  if (!inline?.data) {
    throw new Error("Gemini TTS returned no inlineData audio");
  }
  const rawBuf = Buffer.from(inline.data, "base64");
  const mime = String(inline.mimeType || "audio/L16;rate=24000");
  if (mime.toLowerCase().includes("pcm") || mime.toLowerCase().includes("l16")) {
    const rateMatch = mime.match(/rate=(\d+)/i);
    const rate = rateMatch ? Number(rateMatch[1]) : 24000;
    return {
      buffer: pcmToWavBuffer(rawBuf, rate),
      filename: "fabric_briefing.wav",
      mimeType: "audio/wav",
      provider: "gemini-tts",
    };
  }
  const ext = mime.includes("ogg") ? "ogg" : mime.includes("wav") ? "wav" : "mp3";
  return {
    buffer: rawBuf,
    filename: `fabric_briefing.${ext}`,
    mimeType: mime,
    provider: "gemini-tts",
  };
}

/**
 * Cloud-first spoken briefing synthesizer with strict fallback chain:
 * 1. Cloud Brain `POST /voice/speak` (Deepgram Aura on Cloudflare Workers AI)
 * 2. Gemini TTS REST (`gemini-2.5-flash-preview-tts`)
 * 3. `msedge-tts` fallback
 */
export async function generateSpokenBriefingAudio(
  text: string,
  options: SpokenBriefingOptions = {}
): Promise<SpokenBriefingAudioResult> {
  const clean = cleanTextForSpeech(text);
  if (!clean || clean.length < 2) {
    throw new Error("Text too short for speech synthesis");
  }
  const clipped = capAtSentenceBoundary(clean, 1400);

  const errors: string[] = [];

  // 1. Primary: Cloud Brain (Deepgram Aura)
  try {
    const cloudRes = await synthesizeCloudVoice(
      { text: clipped, speaker: options.speaker || "orion" },
      { fetcher: options.fetcher, ...options.cloudBridgeOptions }
    );
    if (cloudRes.ok && cloudRes.buffer && cloudRes.buffer.length > 0) {
      return {
        buffer: cloudRes.buffer,
        filename: cloudRes.filename || "fabric_briefing.mp3",
        mimeType: cloudRes.mimeType || "audio/mpeg",
        provider: cloudRes.provider || "cloud-deepgram-aura",
      };
    }
    errors.push(`cloud: ${cloudRes.error || "failed"}`);
  } catch (err) {
    errors.push(`cloud: ${err instanceof Error ? err.message : String(err)}`);
  }

  // 2. Fallback 1: Gemini TTS REST
  const geminiKey = (options.geminiApiKey ?? config.geminiApiKey ?? "").trim();
  if (geminiKey) {
    try {
      return await synthesizeWithGeminiTts(clipped, geminiKey, options.fetcher);
    } catch (err) {
      errors.push(`gemini: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else {
    errors.push("gemini: unconfigured");
  }

  // 3. Fallback 2: msedge-tts
  const voice = options.voice || DEFAULT_VOICE;
  try {
    if (options.edgeSynthesizer) {
      const buf = await options.edgeSynthesizer(clipped, voice);
      return {
        buffer: buf,
        filename: "fabric_briefing.mp3",
        mimeType: "audio/mpeg",
        provider: "msedge-tts",
      };
    }
    const outPath = await generateSpeechAudio(clipped, voice);
    try {
      const buf = fs.readFileSync(outPath);
      return {
        buffer: buf,
        filename: "fabric_briefing.mp3",
        mimeType: "audio/mpeg",
        provider: "msedge-tts",
      };
    } finally {
      if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
    }
  } catch (err) {
    errors.push(`edge: ${err instanceof Error ? err.message : String(err)}`);
  }

  throw new Error(`All spoken TTS providers failed (${errors.join("; ")})`);
}

/**
 * Generates an expressive MP3 audio file from text using Edge Neural TTS.
 */
export async function generateSpeechAudio(
  text: string,
  voice: SupportedVoice = DEFAULT_VOICE
): Promise<string> {
  const clean = cleanTextForSpeech(text);
  if (!clean || clean.length < 2) {
    throw new Error("Text too short for speech synthesis");
  }

  // Truncate if exceptionally long to prevent timeout (max ~1200 chars for voice notes)
  const clipped = clean.length > 1200 ? clean.slice(0, 1150) + "... and that completes the summary." : clean;

  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);

  const outPath = path.join(TEMP_TTS_DIR, `tts_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.mp3`);
  const { audioStream } = tts.toStream(clipped);

  const writeStream = fs.createWriteStream(outPath);
  audioStream.pipe(writeStream);

  await new Promise((resolve, reject) => {
    writeStream.on("close", () => resolve(outPath));
    audioStream.on("error", reject);
    writeStream.on("error", reject);
  });

  return outPath;
}
