/**
 * In-app colour contrast — real `globals.css` tokens.
 *
 * `landing.test.ts` checks a small token-level set from `@inkwellio/ui` (the
 * package constants, not the live stylesheet). This suite covers the
 * text/background pairs the in-app surfaces actually use, reading the real
 * values from `apps/web/src/app/globals.css` for both themes.
 *
 * Thresholds: WCAG 2.1 AA — 4.5:1 for normal text, 3:1 for text >= 24px.
 * Every pair below appears at body/small sizes in-app, so it is held to 4.5:1
 * (large headings using the same tokens therefore exceed the 3:1 minimum too).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../../..");
const css = fs.readFileSync(path.join(root, "apps/web/src/app/globals.css"), "utf8");

type Rgba = { r: number; g: number; b: number; a: number };

function extractTokens(blockPattern: RegExp): Record<string, string> {
  const block = blockPattern.exec(css);
  if (!block) throw new Error(`token block not found: ${blockPattern}`);
  const tokens: Record<string, string> = {};
  for (const match of block[1].matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    tokens[match[1]] = match[2].trim();
  }
  return tokens;
}

const dark = extractTokens(/(?:^|\n):root\s*\{([^}]*)\}/);
const light = extractTokens(/\[data-theme="light"\]\s*\{([^}]*)\}/);
const prefersLight = extractTokens(
  /@media\s*\(prefers-color-scheme:\s*light\)\s*\{\s*:root:not\(\[data-theme\]\)\s*\{([^}]*)\}/,
);

function parseColour(value: string): Rgba {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1];
    const n = parseInt(h, 16);
    return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff, a: 1 };
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(value);
  if (rgb) {
    return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: rgb[4] === undefined ? 1 : Number(rgb[4]) };
  }
  throw new Error(`unsupported colour value: ${value}`);
}

function linearise(channel: number): number {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function luminance(c: Rgba): number {
  return 0.2126 * linearise(c.r) + 0.7152 * linearise(c.g) + 0.0722 * linearise(c.b);
}

function composite(fg: Rgba, bg: Rgba): Rgba {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  };
}

function contrastRatio(fg: Rgba, bg: Rgba): number {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const AA_NORMAL = 4.5;

const SURFACES = ["bg-canvas", "bg-surface1", "bg-surface2", "bg-surface3", "workspace-sidebar-bg"];

type Pair = { theme: "dark" | "light"; fg: string; bg: string; label: string };

const pairs: Pair[] = [];
for (const theme of ["dark", "light"] as const) {
  for (const fg of ["text-primary", "text-muted", "text-faint"]) {
    for (const bg of SURFACES) {
      pairs.push({ theme, fg, bg, label: `${theme}: ${fg} on ${bg}` });
    }
  }
  for (const bg of SURFACES) {
    for (const fg of ["status-live", "status-danger"]) {
      pairs.push({ theme, fg, bg, label: `${theme}: ${fg} on ${bg}` });
    }
  }
  pairs.push({ theme, fg: "status-amber", bg: "workspace-sidebar-bg", label: `${theme}: status-amber on workspace-sidebar-bg` });
  pairs.push({ theme, fg: "status-amber", bg: "bg-canvas", label: `${theme}: status-amber on bg-canvas` });
  pairs.push({ theme, fg: "btn-primary-text", bg: "btn-primary-bg", label: `${theme}: btn-primary-text on btn-primary-bg` });
  pairs.push({ theme, fg: "accent-text", bg: "accent", label: `${theme}: accent-text on accent` });
}

describe("In-app colour contrast — uncovered text/background pairs", () => {
  for (const { theme, fg, bg, label } of pairs) {
    it(`${label} >= ${AA_NORMAL}:1`, () => {
      const tokens = theme === "dark" ? dark : light;
      const fgToken = tokens[fg];
      const bgToken = tokens[bg];
      expect(fgToken, `--${fg} (${theme})`).toBeDefined();
      expect(bgToken, `--${bg} (${theme})`).toBeDefined();
      const ratio = contrastRatio(parseColour(fgToken), parseColour(bgToken));
      expect(ratio).toBeGreaterThanOrEqual(AA_NORMAL);
    });
  }

  for (const theme of ["dark", "light"] as const) {
    it(`${theme}: status-live on accent-pinch composited over canvas/surface1 >= ${AA_NORMAL}:1`, () => {
      const tokens = theme === "dark" ? dark : light;
      const pinch = parseColour(tokens["accent-pinch"]);
      for (const surface of ["bg-canvas", "bg-surface1"]) {
        const bg = composite(pinch, parseColour(tokens[surface]));
        const ratio = contrastRatio(parseColour(tokens["status-live"]), bg);
        expect(ratio, `status-live on accent-pinch over ${surface}`).toBeGreaterThanOrEqual(AA_NORMAL);
      }
    });
  }

  it("prefers-color-scheme light block mirrors [data-theme=light] for every covered token", () => {
    const covered = new Set(pairs.flatMap((p) => [p.fg, p.bg]).concat(["accent", "status-danger", "accent-pinch"]));
    for (const token of covered) {
      expect(prefersLight[token], `--${token} in prefers-color-scheme light`).toBe(light[token]);
    }
  });
});
