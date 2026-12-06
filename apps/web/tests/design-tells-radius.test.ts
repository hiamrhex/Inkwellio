import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Static regression guard for the card-radius and tell-removal rules in
 * docs/design/principles.md:
 *
 *   - `--radius-card: 16px` is the one card radius. No `rounded-xl` (12px)
 *     survives on the studio surfaces, and no card rule keeps a hardcoded
 *     16px literal.
 *   - `.feed-eyebrow`, `.feed-lock-badge` and `.feed-tune-legend` are sentence
 *     case. The followers-only lock badges keep their documented all-caps.
 *   - metadata is rendered as separate elements, never joined with `·` or an
 *     em dash, and pager / back labels carry no `→` or `←`.
 *
 * The browser-level proof (computed radius, computed text-transform, rendered
 * strings) lives in tests/verify/design-tells-cdp.mjs.
 */

function source(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

function cssBlock(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) return "";
  const end = css.indexOf("}", start);
  return css.slice(start, end === -1 ? undefined : end);
}

const css = source("../src/app/globals.css");
const feed = source("../src/components/feed/feed-view.tsx");
const dashboard = source("../src/components/studio/dashboard-client.tsx");
const studio = source("../src/components/studio/studio-editor.tsx");
const settings = source("../src/components/studio/settings-privacy-client.tsx");
const search = source("../src/app/search/page.tsx");
const topics = source("../src/app/topics/[slug]/page.tsx");

const CARD_SELECTORS = [
  ".feed-card",
  ".feed-empty",
  ".topic-card",
  ".post-gate-card",
  ".spotlight-card",
  ".workspace-overview-header",
  ".workspace-metric-card",
  ".workspace-empty-state",
  ".workspace-story-row",
  ".studio-prose-card",
] as const;

const ROUNDED_XL_SURFACES = [
  { label: "dashboard", src: dashboard },
  { label: "settings", src: settings },
  { label: "studio editor", src: studio },
] as const;

describe("card radius is one token", () => {
  it("declares --radius-card as 16px", () => {
    expect(css).toMatch(/--radius-card:\s*16px;/);
  });

  it("leaves no rounded-xl (12px) on the studio card surfaces", () => {
    for (const { label, src } of ROUNDED_XL_SURFACES) {
      expect(src, `${label} still uses rounded-xl`).not.toContain("rounded-xl");
    }
  });

  it("every card rule consumes var(--radius-card)", () => {
    for (const selector of CARD_SELECTORS) {
      const block = cssBlock(css, selector);
      expect(block, `${selector} rule is missing`).not.toBe("");
      expect(block, `${selector} does not use the radius token`).toContain(
        "border-radius: var(--radius-card)",
      );
    }
  });

  it("keeps no hardcoded 16px or 1rem card radius", () => {
    expect(css).not.toMatch(/border-radius:\s*16px;/);
    expect(css).not.toMatch(/border-radius:\s*1rem;/);
  });
});

describe("tell removal", () => {
  const SENTENCE_CASE = [".feed-eyebrow", ".feed-lock-badge", ".feed-tune-legend"] as const;

  it("removes all-caps from feed eyebrows, lock badges and legends", () => {
    for (const selector of SENTENCE_CASE) {
      const block = cssBlock(css, selector);
      expect(block, `${selector} rule is missing`).not.toBe("");
      expect(block, `${selector} still forces uppercase`).not.toContain(
        "text-transform: uppercase",
      );
    }
  });

  it("keeps the documented followers-only lock badge in caps", () => {
    const block = css.match(/\.post-lock-badge,\s*\.post-gate-badge \{[\s\S]*?\}/)?.[0] ?? "";
    expect(block, "followers-only lock badge rule is missing").not.toBe("");
    expect(block, "the documented lock badge lost its caps").toContain(
      "text-transform: uppercase",
    );
  });

  it("feed meta row renders no joined middle dot", () => {
    expect(feed).not.toContain('className="feed-dot"');
    expect(feed).not.toContain("·");
  });

  it("dashboard metadata is not joined with a middle dot", () => {
    expect(dashboard).not.toContain("{publication.name} ·");
    expect(dashboard).not.toContain('<span aria-hidden="true">·</span>');
  });

  it("studio status and footer metadata are not joined with a middle dot", () => {
    expect(studio).not.toContain("Saved · v");
    expect(studio).not.toContain("· {publicationName}");
    expect(studio).not.toContain("· Ctrl+S");
  });

  it("settings post counts are not joined with a middle dot", () => {
    expect(settings).not.toContain("published ·");
    expect(settings).not.toContain("drafts ·");
    expect(settings).not.toContain("·");
  });

  it("search and topic metadata use separate elements, not an em dash", () => {
    expect(search).not.toContain(" — ");
    expect(topics).not.toContain(" — ");
  });

  it("pager and back labels carry no appended or prepended arrow", () => {
    expect(search).not.toContain("→");
    expect(topics).not.toContain("→");
    expect(studio).not.toContain("←");
    expect(studio).not.toContain("→");
  });
});
