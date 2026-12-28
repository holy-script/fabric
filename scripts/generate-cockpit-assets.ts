#!/usr/bin/env bun
/**
 * Fabric HQ — East Asian Porcelain Painting UI Asset Generator
 *
 * Generates 4 cohesive Chinese Qinghua / Japanese Kyo-yaki porcelain illustrations
 * under `data/cockpit-assets/` plus square PWA icons (`icon-192.png`, `icon-512.png`)
 * using GEMINI_API_KEY from local env / `.env`.
 */

import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";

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

const ASSETS: Array<{ slug: string; filename: string; width: number; prompt: string }> = [
  {
    slug: "companion",
    filename: "companion.jpg",
    width: 512,
    prompt:
      "Circular East Asian porcelain medallion painting of a tranquil guardian tiger framed by swirling Qinghua cobalt-blue clouds and delicate pine needles on warm ivory-celadon porcelain glaze #EAE7DF, subtle cinnabar red hanko seal accent, fine ceramic brushwork and matte glaze texture, centered clean composition suitable for avatar and app icon, no text, no UI elements, no watermark.",
  },
  {
    slug: "lounge-banner",
    filename: "lounge-banner.jpg",
    width: 1440,
    prompt:
      "Wide panoramic East Asian blue-and-white porcelain painting (Chinese Qinghua and Japanese Kyo-yaki style) of a serene guardian tiger resting beneath gnarled pine and bamboo beside misty mountain water and drifting clouds, Qinghua cobalt blue underglaze brushwork on warm ivory-celadon glaze with soft terracotta-ochre watercolor touches and a tiny cinnabar vermilion hanko seal in the corner, tranquil museum-quality ceramic texture, no text, no watermark.",
  },
  {
    slug: "vault-emblem",
    filename: "vault-emblem.jpg",
    width: 640,
    prompt:
      "East Asian blue-and-white porcelain painting of rolled calligraphy scrolls, bound thread-stitched notebooks, and blooming lotus and plum blossom branches in fine Qinghua cobalt ink wash and soft celadon glaze on warm ivory porcelain #EAE7DF, delicate cinnabar seal accent, clean centered emblem framing, matte ceramic glaze texture, no text, no watermark.",
  },
  {
    slug: "nightshift-moon",
    filename: "nightshift-moon.jpg",
    width: 640,
    prompt:
      "Midnight indigo-and-porcelain East Asian ink painting of a graceful crane beneath a luminous crescent moon and misty cedar branches, deep lacquer navy background #11151E with moonlit silver-blue cobalt brushwork, soft celadon mist, and warm antique gilt accents, serene ceramic glaze aesthetic, centered clean composition, no text, no watermark.",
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
    const tmpPath = path.join(OUT_DIR, `.${asset.slug}.tmp`);
    console.log(`Generating ${asset.slug} -> ${outPath}...`);
    const res = await generateWithGemini(apiKey, asset.prompt, models);
    if (!res) {
      console.warn(`  [skip] Could not generate ${asset.slug}`);
      continue;
    }
    fs.writeFileSync(tmpPath, res.bytes);
    try {
      execFileSync("sips", [
        "-s",
        "format",
        "jpeg",
        "-s",
        "formatOptions",
        "82",
        "-Z",
        String(asset.width),
        tmpPath,
        "--out",
        outPath,
      ], { stdio: "ignore" });
      if (asset.slug === "companion") {
        execFileSync("sips", ["-s", "format", "png", "-z", "512", "512", tmpPath, "--out", path.join(OUT_DIR, "icon-512.png")], { stdio: "ignore" });
        execFileSync("sips", ["-s", "format", "png", "-z", "192", "192", tmpPath, "--out", path.join(OUT_DIR, "icon-192.png")], { stdio: "ignore" });
        console.log("  [ok] Generated PWA icons icon-192.png & icon-512.png");
      }
      fs.unlinkSync(tmpPath);
    } catch {
      fs.renameSync(tmpPath, outPath);
    }
    const finalSize = fs.existsSync(outPath) ? Math.round(fs.statSync(outPath).size / 1024) : 0;
    console.log(
      `  [ok] ${asset.filename} (${finalSize} KB, via ${res.model})`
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
