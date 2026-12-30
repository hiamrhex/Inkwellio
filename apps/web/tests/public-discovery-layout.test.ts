import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Static regression guard for the public discovery pages.
 *
 * These pages are async Server Components backed by Postgres, so a plain
 * `renderToStaticMarkup` cannot exercise their final markup. The guard instead
 * reads the shipped source and asserts the layout contract that broke live:
 * a full-width constrained container, a two-column monochrome card grid with
 * >= 44px targets and a visible focus ring, and real navigation out of the
 * page through the shared reader shell.
 */

function source(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

const topics = source("../src/app/topics/page.tsx");
const topicDetail = source("../src/app/topics/[slug]/page.tsx");
const search = source("../src/app/search/page.tsx");
const css = source("../src/app/globals.css");
const shell = source("../src/components/site-shell.tsx");

describe("public discovery layout regression guard", () => {
  it("constrains /topics to a full-width container instead of a collapsed strip", () => {
    // A flex-column body with `mx-auto` alone shrink-wraps <main> to its
    // longest word (~200px). An explicit width: 100% is the fix.
    expect(topics).toContain('width: "100%"');
    expect(topics).toContain('maxWidth: "56rem"');
    expect(topics).toContain('marginInline: "auto"');
    expect(topics).toContain('paddingInline: "clamp(1rem, 3vw, 1.5rem)"');
  });

  it("shows topics with published posts first and keeps empty topics discoverable", () => {
    expect(topics).toContain('className="topics-grid"');
    expect(topics).toContain('className="topic-card"');
    expect(topics).not.toContain("TOPIC_ROW_STYLE");
    expect(topics).not.toContain("TOPIC_COUNT_STYLE");
    expect(topics).toContain('activePath="/topics"');

    expect(topics).toContain("reading-topic-headline");
    expect(topics).toContain('<details className="topics-quiet">');
    expect(topics.indexOf("activeTopics.map")).toBeLessThan(topics.indexOf("quietTopics.map"));
  });

  it("gives each topic row a 56px target and visible focus ring", () => {
    const cardBlock = css.slice(css.indexOf(".topic-card {" ), css.indexOf(".topic-card:hover"));
    expect(cardBlock).toContain("min-height: 56px");
    expect(css).toMatch(/\.topic-card:focus-visible\s*\{[^}]*outline/);
  });

  it("lets a reader navigate out of /topics through the shared reader shell", () => {
    // The bogus Home / Search / Topics breadcrumb is gone; navigation lives in
    // the single continuous reader top bar.
    expect(topics).not.toContain("Breadcrumb");
    expect(shell).toContain('href="/"');
    expect(shell).toContain('href="/topics"');
    expect(shell).toContain('href="/search"');
    expect(topics).toContain('href={`/topics/${encodeURIComponent(topic.slug)}`}');
  });

  it("renders search results as reading cards with publication attribution and a readable date", () => {
    expect(search).toContain("publicationName");
    expect(search).toContain('className="feed-card-meta"');
    expect(search).toContain("feed-publication");
    expect(search).toContain('className="feed-date"');
    expect(search).toContain('className="feed-card-title"');
    expect(search).toContain("feed-card-link");
    expect(search).toContain('className="feed-excerpt"');
    expect(search).toContain("<time");
    expect(search).toContain("dateLabel(item.publishedAt)");
    expect(search).not.toContain("@{item.publicationSlug}");
    expect(search).not.toContain("toISOString().slice(0, 10)");
  });

  it("shows the active topic filter and a result status on /search", () => {
    expect(search).toContain("Filtered to topic");
    expect(search).toContain("Clear filter");
    expect(search).toContain('role="status"');
    expect(search).toContain('role="alert"');
    expect(search).toContain("Showing {results.items.length}");
    expect(search).toContain("clearFilterHref");
  });

  it("marks topics loading, empty and failure states for assistive tech", () => {
    expect(topics).toContain('<p role="alert" className="topics-empty">');
    expect(topics).toContain('<p role="status" className="topics-empty">Loading topics...</p>');
    expect(topics).toContain(
      '<p role="status" className="topics-empty">There are no posts organized by topic yet.</p>',
    );
    expect(topicDetail).toContain(
      '<p role="alert" className="text-[var(--text-muted)]">Topic feed is temporarily unavailable.</p>',
    );
    expect(topicDetail).toContain(
      '<p role="status" className="text-[var(--text-muted)]">Loading topic...</p>',
    );
  });

  it("applies the same full-width container and navigation to sibling pages", () => {
    for (const [name, text] of [
      ["/topics/[slug]", topicDetail],
      ["/search", search],
    ] as const) {
      expect(text, `${name} needs width: 100%`).toContain('width: "100%"');
      expect(text, `${name} needs a session-aware home link`).toContain('href={session ? "/feed" : "/"}');
    }
    expect(search, "/search needs a link back to /topics").toContain('href="/topics"');
    expect(topicDetail, "/topics/[slug] needs a link back to /topics").toContain('href="/topics"');
  });
});
