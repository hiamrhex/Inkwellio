/**
 * Custom settings checkboxes/radios must stay legible in forced-colors mode
 * and must visibly differ when disabled in both normal and forced-colors mode.
 *
 * These controls paint their own glyphs via ::before/::after, so the UA cannot
 * infer a checked or disabled appearance. The stylesheet therefore needs an
 * explicit `@media (forced-colors: active)` block that covers `:checked`,
 * `:disabled` and `:focus-visible` using system colour keywords.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(
  path.resolve(__dirname, "../src/app/globals.css"),
  "utf8",
);

function extractAtRuleBlocks(source: string, marker: RegExp): string[] {
  const bodies: string[] = [];
  const re = new RegExp(marker.source, marker.flags.includes("g") ? marker.flags : `${marker.flags}g`);
  for (const match of source.matchAll(re)) {
    const open = source.indexOf("{", match.index);
    if (open === -1) continue;
    let depth = 0;
    for (let i = open; i < source.length; i++) {
      if (source[i] === "{") depth++;
      if (source[i] === "}") {
        depth--;
        if (depth === 0) {
          bodies.push(source.slice(open + 1, i));
          break;
        }
      }
    }
  }
  return bodies;
}

type CssRule = { selector: string; declarations: string };

function parseRules(block: string): CssRule[] {
  const stripped = block.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: CssRule[] = [];
  for (const match of stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1].replace(/\s+/g, " ").trim();
    if (selector.startsWith("@") || selector.length === 0) continue;
    rules.push({ selector, declarations: match[2].trim() });
  }
  return rules;
}

const forcedBlocks = extractAtRuleBlocks(css, /@media\s*\(\s*forced-colors:\s*active\s*\)/);
const settingsForcedBodies = forcedBlocks.filter((body) =>
  body.includes(".settings-choice-input"),
);
const forcedRules = settingsForcedBodies.flatMap(parseRules);

function forcedRule(predicate: (rule: CssRule) => boolean): CssRule | undefined {
  return forcedRules.find(
    (rule) => rule.selector.includes(".settings-choice-input") && predicate(rule),
  );
}

const SYSTEM_COLOURS = new Set([
  "canvas",
  "canvastext",
  "buttontext",
  "buttonface",
  "buttonborder",
  "highlight",
  "highlighttext",
  "graytext",
  "field",
  "fieldtext",
]);

describe("settings choice controls — forced colors and disabled states", () => {
  it("declares a forced-colors block covering .settings-choice-input", () => {
    expect(
      settingsForcedBodies.length,
      "missing @media (forced-colors: active) block for .settings-choice-input",
    ).toBeGreaterThan(0);
  });

  it("covers :checked with system colours for the fill and glyph", () => {
    const checkedBefore = forcedRule(
      (rule) =>
        rule.selector.includes(":checked") &&
        rule.selector.includes("::before"),
    );
    expect(checkedBefore, "forced-colors :checked::before rule is missing").toBeDefined();
    expect(checkedBefore?.declarations).toMatch(
      /(?:background-color|border-color):\s*(?:Highlight|HighlightText|CanvasText)\s*;/i,
    );

    const checkedAfter = forcedRule(
      (rule) =>
        rule.selector.includes(":checked") &&
        rule.selector.includes("::after"),
    );
    expect(checkedAfter, "forced-colors :checked::after glyph rule is missing").toBeDefined();
    expect(checkedAfter?.declarations).toMatch(
      /(?:border-color|background-color):\s*(?:Canvas|CanvasText|HighlightText)\s*;/i,
    );
  });

  it("covers :disabled with GrayText border/fill and Canvas glyph", () => {
    const disabledBefore = forcedRule(
      (rule) => rule.selector.includes(":disabled") && rule.selector.includes("::before"),
    );
    expect(disabledBefore, "forced-colors :disabled::before rule is missing").toBeDefined();
    expect(disabledBefore?.declarations).toMatch(/GrayText/i);

    const disabledChecked = forcedRule(
      (rule) =>
        rule.selector.includes(":disabled") &&
        rule.selector.includes(":checked") &&
        rule.selector.includes("::before"),
    );
    expect(
      disabledChecked,
      "forced-colors :disabled:checked::before rule is missing",
    ).toBeDefined();
    expect(disabledChecked?.declarations).toMatch(/GrayText/i);

    const disabledGlyph = forcedRule(
      (rule) =>
        rule.selector.includes(":disabled") &&
        rule.selector.includes(":checked") &&
        rule.selector.includes("::after"),
    );
    expect(
      disabledGlyph,
      "forced-colors :disabled:checked::after rule is missing",
    ).toBeDefined();
    expect(disabledGlyph?.declarations).toMatch(/(?:border-color|background-color):\s*Canvas\s*;/i);
  });

  it("keeps the :focus-visible ring visible with a system colour", () => {
    const focus = forcedRule((rule) => rule.selector.includes(":focus-visible"));
    expect(focus, "forced-colors :focus-visible rule is missing").toBeDefined();
    expect(focus?.declarations).toMatch(/outline(?:-color)?:\s*[^;]*(?:Highlight|CanvasText|ButtonText)/i);
  });

  it("uses only system colour keywords inside forced-colors rules", () => {
    const colourDeclarations = forcedRules.flatMap((rule) =>
      [...rule.declarations.matchAll(/([a-z-]+)\s*:\s*([^;]+);/gi)]
        .filter(([, prop]) => /color/i.test(prop))
        .map(([, prop, value]) => ({ selector: rule.selector, prop, value: value.trim() })),
    );
    expect(colourDeclarations.length).toBeGreaterThan(0);
    for (const declaration of colourDeclarations) {
      expect(
        SYSTEM_COLOURS.has(declaration.value.toLowerCase()),
        `${declaration.selector} uses non-system colour "${declaration.value}" for ${declaration.prop}`,
      ).toBe(true);
    }
  });

  it("styles disabled controls in normal mode with a border/colour change, not opacity alone", () => {
    const outsideForced = extractAtRuleBlocks(css, /@media\s*\(\s*forced-colors:\s*active\s*\)/).reduce(
      (source, body) => source.replace(body, ""),
      css,
    );
    const rules = parseRules(outsideForced).filter((rule) =>
      rule.selector.includes(".settings-choice-input"),
    );

    const disabledUnchecked = rules.find(
      (rule) => rule.selector.includes(":disabled") && rule.selector.includes("::before"),
    );
    expect(disabledUnchecked, "normal-mode :disabled::before rule is missing").toBeDefined();
    expect(disabledUnchecked?.declarations).toMatch(/border-color/i);
    expect(disabledUnchecked?.declarations).toMatch(/border-style/i);

    const disabledChecked = rules.find(
      (rule) =>
        rule.selector.includes(":disabled") &&
        rule.selector.includes(":checked") &&
        rule.selector.includes("::before"),
    );
    expect(disabledChecked, "normal-mode :disabled:checked::before rule is missing").toBeDefined();
    expect(disabledChecked?.declarations).toMatch(/background-color/i);

    const cursor = rules.find(
      (rule) => /^\.settings-choice-input:disabled$/.test(rule.selector),
    );
    expect(cursor?.declarations).toMatch(/cursor:\s*not-allowed/i);
    for (const rule of rules.filter((r) => r.selector.includes(":disabled"))) {
      expect(rule.declarations, "disabled styling must not rely on opacity").not.toMatch(
        /(?:^|;)\s*opacity\s*:/i,
      );
    }
  });
});
