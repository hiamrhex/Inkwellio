import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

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

const css = source("../src/app/globals.css");
const feed = source("../src/components/feed/feed-view.tsx");

const cardStart = feed.indexOf('className="feed-card"');
const commentsAt = feed.indexOf("feed-comments", cardStart);
const cardEnd = feed.indexOf("</li>", commentsAt);
const card = feed.slice(cardStart, cardEnd === -1 ? undefined : cardEnd);

describe("single-column feed", () => {
  it("separates stories with a rule and keeps dates in the byline", () => {
    const row = cssBlock(css, ".feed-card");
    expect(cssValue(row, "border-bottom")).toBe("1px solid var(--border-hairline)");
    expect(cssValue(row, "grid-template-columns")).toBeNull();
    expect(cssValue(cssBlock(css, ".feed-date"), "font-variant-numeric")).toBe("tabular-nums");
    expect(card).not.toContain("feed-card-marker");
    const byline = card.slice(card.indexOf('className="feed-card-meta"'), card.indexOf('className="feed-card-footer"'));
    expect(byline).toContain("feed-publication");
    expect(byline).toContain('className="feed-date"');
    expect(byline).toContain("dateTime={post.publishedAt}");
  });

  it("gives the headline and excerpt distinct type treatments", () => {
    const body = cssBlock(css, ".feed-card-body");
    expect(body, ".feed-card-body rule is missing").not.toBe("");
    expect(cssValue(body, "min-width")).toBe("0");

    const title = cssBlock(css, ".feed-card-title");
    expect(cssValue(title, "font-family")).toBe("var(--font-serif)");
    expect(cssValue(title, "font-weight")).toBe("600");
    expect(cssValue(title, "line-height")).toBe("1.12");

    const excerpt = cssBlock(css, ".feed-excerpt");
    expect(cssValue(excerpt, "font-family")).toBe("var(--font-sans)");
  });

  it("groups the publication and date ahead of the story", () => {
    const bodyAt = card.indexOf('className="feed-card-body"');
    const body = card.slice(bodyAt);
    const publicationAt = body.indexOf("feed-publication");
    const titleAt = body.indexOf('className="feed-card-title"');
    const excerptAt = body.indexOf('className="feed-excerpt"');
    expect(publicationAt).toBeGreaterThan(-1);
    expect(titleAt).toBeGreaterThan(-1);
    expect(excerptAt).toBeGreaterThan(titleAt);
    expect(publicationAt).toBeLessThan(titleAt);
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

describe("feed settings dialog", () => {
  it("announces the settings panel as a modal dialog and cycles focus inside it", () => {
    expect(feed).toContain('role="dialog"');
    expect(feed).toContain('aria-modal="true"');
    expect(feed).toContain('aria-labelledby="feed-tune-title"');
    expect(feed).toContain('id="feed-tune-title"');
    expect(feed).toContain("tunePanelRef");
    expect(feed).toContain("tuneCloseRef.current?.focus()");
    expect(feed).toContain('event.key !== "Tab"');
    expect(feed).toContain("event.preventDefault()");
  });

  it("reopens with the saved choices so cancelled edits do not linger", () => {
    expect(feed).toContain("function openSettings(): void");
    expect(feed).toContain("setDraftTopics(savedPreferences.topicSlugs)");
    expect(feed).toContain("setDraftTab(savedPreferences.defaultTab)");
    expect(feed).toContain("tuneOpen ? closeSettings() : openSettings()");
  });
});

describe("shared Feed links", () => {
  it("restores a valid view and falls back to the reader default for invalid tabs", async () => {
    const { resolveFeedView } = await import("../src/components/feed/feed-types");
    expect(resolveFeedView("latest", "tactics", "following")).toEqual({ tab: "latest", topic: "tactics" });
    expect(resolveFeedView("invalid", "", "following")).toEqual({ tab: "following", topic: "" });
  });
});
