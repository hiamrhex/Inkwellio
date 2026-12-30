import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Static regression guard for the measured in-app look-and-feed pass:
 *
 *   - feed rows are hairline-separated rows, not boxed cards;
 *   - the active sidebar item uses a surface tint, not a left-edge accent bar;
 *   - in-app transitions are scoped to <=150ms and the studio drawer uses the
 *     scoped motion token;
 *   - the reading-pitch mark has no page-entry trace animation;
 *   - the reading body keeps its 17px / 1.7 / 65ch measure.
 *
 * Browser-level computed-style and screenshot proof lives in the audit
 * harnesses recorded with the PR.
 */

function source(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function blocks(css: string, selector: string): string[] {
  const pattern = new RegExp(
    `(?:^|\\n)[ \\t]*${escapeRegExp(selector)}\\s*\\{([^}]*)\\}`,
    "g",
  );
  return [...css.matchAll(pattern)].map((match) => match[1]);
}

function block(css: string, selector: string): string {
  const found = blocks(css, selector);
  return found.length === 1 ? found[0] : "";
}

function value(blockText: string, property: string): string | null {
  const match = blockText.match(new RegExp(`${escapeRegExp(property)}:\\s*([^;]+);`));
  return match ? match[1].trim() : null;
}

function durationMs(blockText: string, property: string): number | null {
  const raw = value(blockText, property);
  if (raw === null) return null;
  const match = raw.match(/^(\d+)ms$/);
  return match ? Number(match[1]) : null;
}

const css = source("../src/app/globals.css").replace(/\r\n/g, "\n");

describe("in-app look and feed polish", () => {
  it("keeps feed rows hairline-separated rather than boxed cards", () => {
    const rows = blocks(css, ".feed-card");
    expect(rows.length).toBeGreaterThan(0);
    const row = rows.find((rule) => rule.includes("border-bottom"));
    expect(row, "feed card hairline rule is missing").toBeDefined();
    expect(value(row!, "border-bottom")).toBe(
      "1px solid var(--border-hairline)",
    );
    for (const rule of rows) {
      expect(rule).not.toContain("border-top");
      expect(rule).not.toContain("border-radius");
      expect(rule).not.toContain("background");
      expect(rule).not.toContain("box-shadow");
      expect(rule).not.toContain("status-live");
    }
  });

  it("marks the active sidebar destination with a surface tint and no left-edge bar", () => {
    const active = block(css, '.workspace-nav-link[data-active="true"]');
    expect(active, "active workspace nav rule is missing").not.toBe("");
    expect(value(active, "background")).toBe("var(--bg-surface3)");
    expect(value(active, "color")).toBe("var(--text-primary)");
    expect(active).not.toContain("box-shadow");
    expect(active).not.toContain("status-live");

    const navLink = block(css, ".workspace-nav-link");
    expect(value(navLink, "min-height")).toBe("44px");

    const settingsActive = blocks(
      css,
      '.settings-group a[aria-current="location"]',
    );
    expect(settingsActive.length, "settings active rule is missing").toBe(1);
    expect(value(settingsActive[0], "background")).toBe("var(--bg-surface3)");
    expect(settingsActive[0]).not.toContain("box-shadow");
    expect(settingsActive[0]).not.toContain("status-live");
    expect(settingsActive[0]).not.toContain("transparent");
  });

  it("scopes in-app transitions to 150ms or less without changing global motion tokens", () => {
    const scoped = block(css, ".workspace-shell,\n.studio-shell");
    expect(scoped, "scoped in-app motion block is missing").not.toBe("");
    for (const token of ["--dur-fast", "--dur-base", "--duration-hover"]) {
      const ms = durationMs(scoped, token);
      expect(ms, `${token} is not declared in the in-app scope`).not.toBeNull();
      expect(ms!).toBeGreaterThan(0);
      expect(ms!).toBeLessThanOrEqual(150);
    }

    const bodyScoped = block(
      css,
      "body:has(.workspace-shell),\nbody:has(.studio-shell)",
    );
    expect(bodyScoped, "scoped body transition rule is missing").not.toBe("");
    const bodyMs = durationMs(bodyScoped, "transition-duration");
    expect(bodyMs).not.toBeNull();
    expect(bodyMs!).toBeLessThanOrEqual(150);

    const root = blocks(css, ":root").find((rule) =>
      rule.includes("--dur-fast"),
    );
    expect(root, "root motion tokens are missing").toBeDefined();
    expect(value(root!, "--dur-fast")).toBe("180ms");
    expect(value(root!, "--dur-base")).toBe("260ms");
    expect(value(root!, "--duration-hover")).toBe("180ms");

    const drawer = block(css, ".studio-drawer");
    expect(drawer).toContain("var(--dur-fast)");
    expect(drawer).not.toMatch(/\b180ms\b/);
  });

  it("removes the page-entry reading-pitch trace animation while keeping reduced-motion suppression", () => {
    expect(css).not.toContain("reading-pitch-trace");
    expect(css).not.toMatch(/\.reading-pitch-circle\s*\{[^}]*animation/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).toContain("animation-duration: 0.01ms !important;");
    expect(css).toContain("transition-duration: 0.01ms !important;");
  });

  it("keeps the editorial reading measure at 17px, 1.7 line-height and 65ch", () => {
    const reading = block(css, ".editorial-reading");
    expect(value(reading, "font-size")).toBe("1.0625rem");
    expect(value(reading, "line-height")).toBe("1.7");
    expect(value(reading, "max-width")).toBe("65ch");
  });

  it("keeps feed and reading navigation links at the 44px touch target", () => {
    const feedTitle = block(css, ".feed-card-link");
    expect(value(feedTitle, "display")).toBe("inline-flex");
    expect(value(feedTitle, "min-height")).toBe("44px");

    const chip = block(css, ".feed-topic-chip");
    expect(value(chip, "min-width")).toBe("44px");
    expect(value(chip, "justify-content")).toBe("center");

    const readingNav = block(css, ".article-reading-nav a");
    expect(value(readingNav, "min-width")).toBe("44px");
    expect(value(readingNav, "min-height")).toBe("44px");
  });

  it("places the settings search focus ring on the input itself", () => {
    expect(block(css, ".settings-search:focus-within")).toBe("");
    const focusRule = block(css, ".settings-search input:focus-visible");
    expect(focusRule, "settings search focus-visible rule is missing").not.toBe(
      "",
    );
    expect(value(focusRule, "outline")).toBe("2px solid var(--focus-ring)");
    expect(value(focusRule, "outline-offset")).toBe("-2px");
  });
});
