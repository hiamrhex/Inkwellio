import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Static regression guard for docs/design/principles.md section 9:
 *
 *   - a feed card is a teamsheet row: the existing date becomes a small
 *     fixed-width left marker, and the publication name and title stack in
 *     the body column to its right;
 *   - the marker stays a quiet stat (mono, faint, tabular figures), the title
 *     carries the card in the display face, and the excerpt stays in the
 *     reading face;
 *   - follow state, own-publication gating, the lock gate and the comment
 *     count keep their existing markup and bindings.
 *
 * The browser-level proof (computed sizes, overflow, tap targets) lives in
 * tests/verify/design-tells-cdp.mjs and tests/verify/reader-type-cdp.mjs.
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

function cssValue(block: string, property: string): string | null {
  const match = block.match(new RegExp(`${property}:\\s*([^;]+);`));
  return match ? match[1].trim() : null;
}

function balancedBlock(css: string, start: number): string {
  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(start, i + 1);
    }
  }
  return "";
}

function mobileFeedBlock(css: string): string {
  const marker = "@media (max-width: 640px) {";
  let from = 0;
  for (;;) {
    const at = css.indexOf(marker, from);
    if (at === -1) return "";
    const block = balancedBlock(css, at);
    if (block.includes(".feed-card {")) return block;
    from = at + marker.length;
  }
}

const css = source("../src/app/globals.css");
const feed = source("../src/components/feed/feed-view.tsx");

const cardStart = feed.indexOf('className="feed-card"');
const commentsAt = feed.indexOf("feed-comments", cardStart);
const cardEnd = feed.indexOf("</li>", commentsAt);
const card = feed.slice(cardStart, cardEnd === -1 ? undefined : cardEnd);

describe("feed card teamsheet row", () => {
  it("puts the date in a fixed-width left marker", () => {
    const row = cssBlock(css, ".feed-card-row");
    expect(row, ".feed-card-row rule is missing").not.toBe("");
    expect(cssValue(row, "display")).toBe("grid");
    expect(cssValue(row, "grid-template-columns")).toBe("4rem minmax(0, 1fr)");
    expect(cssValue(row, "column-gap")).toBe("1rem");
    expect(cssValue(row, "align-items")).toBe("start");

    const marker = cssBlock(css, ".feed-card-marker");
    expect(marker, ".feed-card-marker rule is missing").not.toBe("");
    expect(cssValue(marker, "font-variant-numeric")).toBe("tabular-nums");

    const date = cssBlock(css, ".feed-date");
    expect(cssValue(date, "display")).toBe("block");
    expect(cssValue(date, "font-family")).toBe("var(--font-mono)");
    expect(cssValue(date, "font-size")).toBe("0.625rem");
    expect(cssValue(date, "color")).toBe("var(--text-faint)");
  });

  it("stacks the mono publication name and the display title in the body", () => {
    const body = cssBlock(css, ".feed-card-body");
    expect(body, ".feed-card-body rule is missing").not.toBe("");
    expect(cssValue(body, "min-width")).toBe("0");

    const title = cssBlock(css, ".feed-card-title");
    expect(cssValue(title, "margin")).toBe("6px 0 0");
    expect(cssValue(title, "font-family")).toBe("var(--font-display)");
    expect(cssValue(title, "font-size")).toBe("clamp(1.625rem, 3vw, 2rem)");
    expect(cssValue(title, "font-weight")).toBe("400");
    expect(cssValue(title, "letter-spacing")).toBe("-0.02em");
    expect(cssValue(title, "line-height")).toBe("1.12");

    const excerpt = cssBlock(css, ".feed-excerpt");
    expect(cssValue(excerpt, "margin")).toBe("10px 0 0");
    expect(cssValue(excerpt, "font-family")).toBe("var(--font-serif)");
  });

  it("keeps the marker column fixed on mobile", () => {
    const mobile = mobileFeedBlock(css);
    expect(mobile, "feed mobile rule is missing").not.toBe("");
    expect(cssValue(cssBlock(mobile, ".feed-card"), "padding")).toBe(
      "16px 18px 14px",
    );
    expect(
      cssBlock(mobile, ".feed-card-row"),
      "the marker column must not reflow on mobile",
    ).toBe("");
  });

  it("nests the date marker beside the body", () => {
    expect(card, "feed card markup is missing").not.toBe("");
    const markerAt = card.indexOf('className="feed-card-marker"');
    const bodyAt = card.indexOf('className="feed-card-body"');
    expect(markerAt).toBeGreaterThan(-1);
    expect(bodyAt).toBeGreaterThan(markerAt);

    const marker = card.slice(markerAt, bodyAt);
    expect(marker).toContain('className="feed-date"');
    expect(marker).toContain("dateTime={post.publishedAt}");
    expect(marker).toContain("{dateLabel(post.publishedAt)}");
    expect(marker).not.toContain("feed-publication");
    expect(marker).not.toContain("feed-card-title");
  });

  it("orders publication, title and excerpt inside the body", () => {
    const bodyAt = card.indexOf('className="feed-card-body"');
    const body = card.slice(bodyAt);
    const publicationAt = body.indexOf("feed-publication");
    const titleAt = body.indexOf('className="feed-card-title"');
    const excerptAt = body.indexOf('className="feed-excerpt"');
    expect(publicationAt).toBeGreaterThan(-1);
    expect(titleAt).toBeGreaterThan(publicationAt);
    expect(excerptAt).toBeGreaterThan(titleAt);
  });

  it("preserves follow, lock and comment behavior", () => {
    expect(card).toContain('data-following={following ? "true" : undefined}');
    expect(card).toContain("aria-pressed={following}");
    expect(card).toContain("disabled={followPending}");
    expect(card).toContain(
      "onClick={() => void toggleFollow(post.publication.slug)}",
    );
    expect(card).toContain("{isOwnPublication ? null : (");
    expect(card).toContain("{post.locked ? (");
    expect(card).toContain(
      '<span className="feed-lock-badge">Followers only</span>',
    );
    expect(card).toContain("Follow @{post.publication.slug} to read");
    expect(card).toContain(
      '{post.commentCount} {post.commentCount === 1 ? "comment" : "comments"}',
    );
  });
});
