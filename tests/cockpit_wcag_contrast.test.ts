import { describe, expect, test } from "bun:test";
import { SUNDAY_STUDIO_CSS } from "../src/web/ui-styles.js";

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  if (full.length !== 6) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractBlock(css: string, selectorRegex: RegExp): string {
  const m = css.match(selectorRegex);
  return m ? m[1] : "";
}

function parseCustomProps(block: string): Record<string, string> {
  const props: Record<string, string> = {};
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block)) !== null) {
    props[m[1].toLowerCase()] = m[2].trim();
  }
  return props;
}

function resolveColor(val: string, vars: Record<string, string>): string {
  const trimmed = val.trim();
  const varMatch = trimmed.match(/^var\((--[a-z0-9-]+)\)$/i);
  if (varMatch) {
    const key = varMatch[1].toLowerCase();
    return vars[key] || trimmed;
  }
  return trimmed;
}

function blendRgbaOverHex(rgba: string, bgHex: string): string {
  const m = rgba.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return rgba;
  const r = Number(m[1]);
  const g = Number(m[2]);
  const b = Number(m[3]);
  const a = m[4] === undefined ? 1 : Number(m[4]);
  const [br, bg, bb] = hexToRgb(bgHex);
  const outR = Math.round(r * a + br * (1 - a));
  const outG = Math.round(g * a + bg * (1 - a));
  const outB = Math.round(b * a + bb * (1 - a));
  return `#${[outR, outG, outB].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

function extractRuleColors(
  css: string,
  selector: string,
  vars: Record<string, string>
): { color?: string; background?: string } {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, "i");
  const m = css.match(re);
  if (!m) return {};
  const body = m[1];
  const colorMatch = body.match(/(?:^|;|\s)color\s*:\s*([^;]+);/i);
  const bgMatch = body.match(/background(?:-color)?\s*:\s*([^;]+);/i);
  return {
    color: colorMatch ? resolveColor(colorMatch[1], vars) : undefined,
    background: bgMatch ? resolveColor(bgMatch[1], vars) : undefined,
  };
}

describe("Fabric HQ — WCAG 2.1 AA Contrast & Soft Light Mode", () => {
  const darkVars = parseCustomProps(extractBlock(SUNDAY_STUDIO_CSS, /:root\s*\{([^}]*)\}/));
  const lightVars = {
    ...darkVars,
    ...parseCustomProps(extractBlock(SUNDAY_STUDIO_CSS, /\[data-theme="light"\]\s*\{([^}]*)\}/)),
  };

  test("Light mode enforces soft low-glare Porcelain & Celadon luminance ceiling (no pure #FFFFFF)", () => {
    expect(lightVars["--bg"].toUpperCase()).not.toBe("#FFFFFF");
    expect(lightVars["--surface"].toUpperCase()).not.toBe("#FFFFFF");
    expect(lightVars["--surface-2"].toUpperCase()).not.toBe("#FFFFFF");
    expect(relativeLuminance(lightVars["--bg"])).toBeLessThanOrEqual(0.88);
    expect(relativeLuminance(lightVars["--surface"])).toBeLessThanOrEqual(0.88);
    expect(relativeLuminance(lightVars["--surface-2"])).toBeLessThanOrEqual(0.88);
  });

  test("Dark theme (Midnight Lacquer) passes WCAG 2.1 AA (>= 4.5:1) for text, muted, accents, chips, and all buttons", () => {
    for (const bgKey of ["--bg", "--surface", "--surface-2"]) {
      const bg = darkVars[bgKey];
      expect(contrastRatio(darkVars["--text"], bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(darkVars["--muted"], bg)).toBeGreaterThanOrEqual(4.5);
    }

    for (const accentKey of ["--peach", "--matcha", "--peri", "--butter", "--danger"]) {
      expect(contrastRatio(darkVars[accentKey], darkVars["--surface"])).toBeGreaterThanOrEqual(4.5);
    }

    for (const btn of [".btn-peach", ".btn-matcha", ".btn-peri", ".btn-butter"]) {
      const rule = extractRuleColors(SUNDAY_STUDIO_CSS, btn, darkVars);
      expect(rule.background).toBeDefined();
      expect(rule.color).toBeDefined();
      expect(contrastRatio(rule.color!, rule.background!)).toBeGreaterThanOrEqual(4.5);
    }

    const dangerBtn = extractRuleColors(SUNDAY_STUDIO_CSS, ".btn-danger", darkVars);
    expect(dangerBtn.background).toBeDefined();
    expect(dangerBtn.color).toBeDefined();
    const blendedDangerBg = dangerBtn.background!.startsWith("rgb")
      ? blendRgbaOverHex(dangerBtn.background!, darkVars["--surface"])
      : dangerBtn.background!;
    expect(contrastRatio(dangerBtn.color!, blendedDangerBg)).toBeGreaterThanOrEqual(4.5);

    // Chip contrast checks on surface-2
    for (const accentKey of ["--peach", "--matcha", "--peri", "--butter"]) {
      expect(contrastRatio(darkVars[accentKey], darkVars["--surface-2"])).toBeGreaterThanOrEqual(4.5);
    }
    const activeChip = extractRuleColors(SUNDAY_STUDIO_CSS, ".chip.active", darkVars);
    expect(activeChip.background).toBeDefined();
    expect(activeChip.color).toBeDefined();
    expect(contrastRatio(activeChip.color!, activeChip.background!)).toBeGreaterThanOrEqual(4.5);
  });

  test("Light theme (Porcelain & Celadon) passes WCAG 2.1 AA (>= 4.5:1) for text, muted, accents, chips, and all buttons", () => {
    for (const bgKey of ["--bg", "--surface", "--surface-2"]) {
      const bg = lightVars[bgKey];
      expect(contrastRatio(lightVars["--text"], bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(lightVars["--muted"], bg)).toBeGreaterThanOrEqual(4.5);
    }

    for (const accentKey of ["--peach", "--matcha", "--peri", "--butter", "--danger"]) {
      expect(contrastRatio(lightVars[accentKey], lightVars["--surface"])).toBeGreaterThanOrEqual(4.5);
    }

    for (const btn of [".btn-peach", ".btn-matcha", ".btn-peri", ".btn-butter"]) {
      const lightRule = extractRuleColors(SUNDAY_STUDIO_CSS, `[data-theme="light"] ${btn}`, lightVars);
      const baseRule = extractRuleColors(SUNDAY_STUDIO_CSS, btn, lightVars);
      const fg = lightRule.color ?? baseRule.color;
      const bg = lightRule.background ?? baseRule.background;
      expect(bg).toBeDefined();
      expect(fg).toBeDefined();
      expect(contrastRatio(fg!, bg!)).toBeGreaterThanOrEqual(4.5);
    }

    const lightDanger = extractRuleColors(SUNDAY_STUDIO_CSS, `[data-theme="light"] .btn-danger`, lightVars);
    const baseDanger = extractRuleColors(SUNDAY_STUDIO_CSS, ".btn-danger", lightVars);
    const dFg = lightDanger.color ?? baseDanger.color;
    const dBgRaw = lightDanger.background ?? baseDanger.background;
    expect(dBgRaw).toBeDefined();
    expect(dFg).toBeDefined();
    const dBg = dBgRaw!.startsWith("rgb")
      ? blendRgbaOverHex(dBgRaw!, lightVars["--surface"])
      : dBgRaw!;
    expect(contrastRatio(dFg!, dBg)).toBeGreaterThanOrEqual(4.5);

    // Chip contrast checks on surface-2
    for (const accentKey of ["--peach", "--matcha", "--peri", "--butter"]) {
      expect(contrastRatio(lightVars[accentKey], lightVars["--surface-2"])).toBeGreaterThanOrEqual(4.5);
    }
    const lightActiveChip = extractRuleColors(SUNDAY_STUDIO_CSS, `[data-theme="light"] .chip.active`, lightVars);
    const baseActiveChip = extractRuleColors(SUNDAY_STUDIO_CSS, ".chip.active", lightVars);
    const acFg = lightActiveChip.color ?? baseActiveChip.color;
    const acBg = lightActiveChip.background ?? baseActiveChip.background;
    expect(acFg).toBeDefined();
    expect(acBg).toBeDefined();
    expect(contrastRatio(acFg!, acBg!)).toBeGreaterThanOrEqual(4.5);
  });
});
