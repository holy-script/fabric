#!/usr/bin/env bun
/**
 * Fabric HQ — Nano Banana Cozy Studio UI Asset Generator
 *
 * Generates 4 lightweight, cohesive clay/risograph/lo-fi studio illustrations
 * under `data/cockpit-assets/` using GEMINI_API_KEY from local env / `.env`.
 */

import fs from "fs";
import path from "path";

const OUT_DIR = path.resolve(process.cwd(), "data/cockpit-assets");

function loadGeminiKey(): string {
  if (process.env.GEMINI_API_KEY?.trim()) return process.env.GEMINI_API_KEY.trim();
  const envPath = path.resolve(process.cwd(), ".env");
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, "utf8");
    const m = raw.match(/^GEMINI_API_KEY\s*=\s*(.+)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  return "";
}

const ASSETS: Array<{ slug: string; filename: string; prompt: string }> = [
  {
    slug: "companion",
    filename: "companion.png",
    prompt:
      "Cute cozy minimalist 3D soft matte clay studio companion mascot orb floating gently, wearing tiny retro round headphones, warm soft peach and periwinkle glow, dark twilight slate background #1C1E2C, playful lo-fi Sunday studio aesthetic, clean centered composition, no text, no watermark.",
  },
  {
    slug: "lounge-banner",
    filename: "lounge-banner.png",
    prompt:
      "Wide atmospheric cozy lo-fi creative studio desk shelf illustration in soft matte clay and risograph style, featuring a spinning vinyl record, ceramic matcha cup, open dotted notebook, tiny potted plant, and warm desk lamp glowing peach #FF9F7A against deep twilight periwinkle #14151F and #25283A, peaceful Japanese city-pop evening mood, no text, no people, no watermark.",
  },
  {
    slug: "vault-emblem",
    filename: "vault-emblem.png",
    prompt:
      "Playful minimalist soft matte clay illustration of stacked retro cassette tapes, glowing buttercream index cards #F6DC8C, and tiny twinkling periwinkle constellation stars #9BB1FF floating on a solid deep slate background #1C1E2C, cozy indie creative aesthetic, clean emblem framing, no text, no watermark.",
  },
  {
    slug: "nightshift-moon",
    filename: "nightshift-moon.png",
    prompt:
      "Cozy playful soft matte clay illustration of a peaceful crescent moon wearing a tiny pastel sleep mask resting next to a warm miniature glowing desk lamp, buttercream #F6DC8C and periwinkle #9BB1FF accents on deep twilight slate background #1C1E2C, charming studio aesthetic, centered icon style, no text, no watermark.",
  },
];

async function generateWithGemini(
  apiKey: string,
  prompt: string,
  models: string[]
): Promise<{ bytes: Buffer; mimeType: string; model: string } | null> {
  for (const model of models) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseModalities: ["TEXT", "IMAGE"],
          },
        }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!resp.ok) {
        console.warn(`  [warn] ${model} HTTP ${resp.status}`);
        continue;
      }
      const data = (await resp.json()) as any;
      const parts: any[] = data?.candidates?.[0]?.content?.parts || [];
      const imgPart = parts.find((p) => p?.inlineData?.data);
      if (!imgPart) {
        console.warn(`  [warn] ${model} returned no inlineData image`);
        continue;
      }
      const bytes = Buffer.from(imgPart.inlineData.data, "base64");
      const mimeType = String(imgPart.inlineData.mimeType || "image/png");
      return { bytes, mimeType, model };
    } catch (err) {
      console.warn(
        `  [warn] ${model} error:`,
        err instanceof Error ? err.message : String(err)
      );
    }
  }
  return null;
}

async function main() {
  const apiKey = loadGeminiKey();
  if (!apiKey) {
    console.error("GEMINI_API_KEY not found in env or .env");
    process.exit(1);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const models = [
    "gemini-2.5-flash-image",
    "gemini-2.0-flash-exp-image-generation",
    "gemini-3.5-flash-image",
  ];

  let okCount = 0;
  for (const asset of ASSETS) {
    const outPath = path.join(OUT_DIR, asset.filename);
    console.log(`Generating ${asset.slug} -> ${outPath}...`);
    const res = await generateWithGemini(apiKey, asset.prompt, models);
    if (!res) {
      console.warn(`  [skip] Could not generate ${asset.slug}`);
      continue;
    }
    fs.writeFileSync(outPath, res.bytes);
    console.log(
      `  [ok] ${asset.filename} (${Math.round(res.bytes.length / 1024)} KB, ${res.mimeType}, via ${res.model})`
    );
    okCount++;
  }

  console.log(`\nDone: ${okCount}/${ASSETS.length} assets generated under ${OUT_DIR}`);
  if (okCount === 0) process.exit(1);
}

main().catch((err) => {
  console.error("Fatal:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
