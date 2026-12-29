import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Static regression guard for the publication page and the shared sidebar.
 *
 * These are async Server Components behind Postgres, so the final markup cannot
 * be rendered with `renderToStaticMarkup`. This guard reads the shipped source
 * and asserts the visual contract: sentence-case section labels, a quiet
 * breadcrumb with one emphasized item, a serif masthead with one compact meta
 * row, and a hairline-separated post list with a fixed-width quiet date.
 *
 * Behaviour is deliberately out of scope here: the Follow button props and the
 * reader data are asserted unchanged so this stays a visual/structural pass.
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

const page = source("../src/app/p/[handle]/page.tsx");
const shell = source("../src/components/workspace-shell.tsx");
const css = source("../src/app/globals.css");

describe("sidebar section labels are sentence case", () => {
  it("renders Reading and Writing as written, not tracked-out capitals", () => {
    expect(shell).toContain('<p className="workspace-nav-label">Reading</p>');
    expect(shell).toContain('<p className="workspace-nav-label">Writing</p>');

    const label = cssBlock(css, ".workspace-nav-label");
    expect(label, ".workspace-nav-label rule is missing").not.toBe("");
    expect(label).not.toMatch(/text-transform:\s*uppercase/);
    expect(label).not.toMatch(/letter-spacing:\s*0\.08em/);
    // Secondary-label treatment: sans, 12px, faint ink.
    expect(label).toContain("font-size: 0.75rem");
    expect(label).toContain("color: var(--text-faint)");
  });
});

describe("breadcrumb is one quiet line with a single emphasized item", () => {
  it("keeps Home and Topics receded and the handle as the only current item", () => {
    expect(page).toContain('className="publication-breadcrumb"');
    expect(page).toContain("publication-breadcrumb-link");
    expect(page).toContain("publication-breadcrumb-current");
    expect(page).toContain('aria-current="page"');
    // The old three-equal-weight row is gone.
    expect(page).not.toContain(
      'className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--text-muted)]"',
    );
  });

  it("styles trail links faint and the current item primary", () => {
    const nav = cssBlock(css, ".publication-breadcrumb");
    const link = cssBlock(css, ".publication-breadcrumb-link");
    const current = cssBlock(css, ".publication-breadcrumb-current");
    expect(nav, ".publication-breadcrumb rule is missing").not.toBe("");
    expect(nav).toContain("color: var(--text-faint)");
    expect(link).toContain("color: var(--text-faint)");
    expect(link).toContain("min-height: 44px");
    expect(current).toContain("color: var(--text-primary)");
    // One uniform trail typeface; emphasis comes from color/weight, not a
    // different family for the handle.
    expect(current).toContain("font-family: var(--font-sans)");
    expect(current).not.toContain("font-family: var(--font-mono)");
  });
});

describe("publication header reads as a masthead with one compact meta row", () => {
  it("puts the serif name first and gathers handle, follow and count together", () => {
    expect(page).toContain('className="publication-masthead"');
    expect(page).toContain('className="publication-masthead-title"');
    expect(page).toContain('className="publication-masthead-meta"');
    expect(page).toContain('className="publication-masthead-handle"');
    expect(page).toContain("<FollowButton");
  });

  it("styles the masthead title in the display serif at masthead scale", () => {
    const title = cssBlock(css, ".publication-masthead-title");
    expect(title, ".publication-masthead-title rule is missing").not.toBe("");
    expect(title).toContain("font-family: var(--font-display)");
    expect(title).toMatch(/font-size:\s*clamp\(/);
    expect(title).toContain("line-height: 1.05");
  });

  it("keeps the Follow button contract and follower data untouched", () => {
    expect(page).toContain("initialFollowing={reader.isFollowing}");
    expect(page).toContain("initialFollowerCount={reader.followerCount}");
    expect(page).toContain("isOwner={isOwner}");
    expect(page).toContain("viewerSignedIn={isSignedIn}");
    expect(page).toContain("signInNext={`/p/${publication.slug}`}");
  });
});

describe("post list is hairline-separated, not boxed", () => {
  it("uses a fixed-width quiet date and a full-weight title", () => {
    expect(page).toContain('className="publication-post-list"');
    expect(page).toContain('className="publication-post-item"');
    expect(page).toContain('className="publication-post-date"');
    expect(page).toContain("publication-post-title");
    expect(page).toContain("FOCUS_RING");
    expect(page).not.toContain('className="space-y-6"');
  });

  it("separates entries with a hairline and keeps the date quiet", () => {
    const item = cssBlock(css, ".publication-post-item");
    const date = cssBlock(css, ".publication-post-date");
    const title = cssBlock(css, ".publication-post-title");
    expect(item, ".publication-post-item rule is missing").not.toBe("");
    expect(item).toContain("border-bottom: 1px solid var(--border-hairline)");
    expect(item).toContain("grid-template-columns:");
    expect(date).toContain("font-family: var(--font-mono)");
    expect(title).toContain("font-family: var(--font-display)");
    // No card surface on the entry.
    expect(item).not.toMatch(/background(?:-color)?:/);
  });

  it("keeps post links unprefetched and at the 44px tap target", () => {
    expect(page).toContain("prefetch={false}");
    const title = cssBlock(css, ".publication-post-title");
    expect(title).toContain("min-height: 44px");
  });

  it("renders each post date as a readable UTC date, never a raw ISO slice", () => {
    expect(page).not.toContain("publishedAt.toISOString().slice(0, 10)");
    expect(page).toContain("Intl.DateTimeFormat");
    expect(page).toContain('timeZone: "UTC"');
    expect(page).toContain("dateLabel(item.publishedAt)");
  });
});

/**
 * The shared breadcrumb system (principles.md section 8) is not publication-only:
 * /search, /topics/[slug] and /p/[handle]/[slug] must use the same four classes
 * instead of their own inline rows. Each route keeps its own trail; only the
 * last item is the emphasized, non-interactive current item.
 */

const searchRoute = source("../src/app/search/page.tsx");
const topicRoute = source("../src/app/topics/[slug]/page.tsx");
const postRoute = source("../src/app/p/[handle]/[slug]/page.tsx");

function breadcrumbMarkup(src: string): string {
  const anchor = src.indexOf('className="publication-breadcrumb"');
  if (anchor === -1) return "";
  const start = src.lastIndexOf("<nav", anchor);
  const end = src.indexOf("</nav>", anchor);
  if (start === -1 || end === -1) return "";
  return src.slice(start, end);
}

const OLD_BREADCRUMB_CLASS =
  'className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--text-muted)]"';

const READER_ROUTES = [
  {
    route: "/search",
    src: searchRoute,
    trail: ["Home", "Topics", "Search"],
  },
  {
    route: "/topics/[slug]",
    src: topicRoute,
    trail: ["Home", "Topics", "{topicName}"],
  },
] as const;

describe("search and topic routes share one breadcrumb system", () => {
  for (const { route, src, trail } of READER_ROUTES) {
    describe(route, () => {
      it("uses the shared publication-breadcrumb classes", () => {
        const block = breadcrumbMarkup(src);
        expect(block, `${route}: shared breadcrumb markup is missing`).not.toBe("");
        expect(block).toContain('className="publication-breadcrumb"');
        expect(block).toContain("publication-breadcrumb-link");
        expect(block).toContain("publication-breadcrumb-sep");
        expect(block).toContain("publication-breadcrumb-current");
      });

      it("keeps its own trail and exactly one current item at the end", () => {
        const block = breadcrumbMarkup(src);
        const positions = trail.map((label) => block.indexOf(label));
        expect(positions.every((p) => p >= 0), `${route}: trail item missing`).toBe(true);
        expect([...positions].sort((a, b) => a - b)).toEqual(positions);
        expect(block.match(/aria-current="page"/g) ?? []).toHaveLength(1);
        // The current item is the last element and is not a link.
        expect(block).toMatch(
          /<span[^>]*aria-current="page"[^>]*className="publication-breadcrumb-current"/,
        );
      });

      it("leaves no route-specific inline breadcrumb markup", () => {
        expect(src).not.toContain(OLD_BREADCRUMB_CLASS);
        const block = breadcrumbMarkup(src);
        expect(block).not.toContain("text-sm");
        expect(block).not.toContain("gap-x-3");
        expect(block).not.toMatch(/<span aria-hidden="true">\/<\/span>/);
      });
    });
  }

  it("keeps every trail link at the 44px tap target via the shared rule", () => {
    const link = cssBlock(css, ".publication-breadcrumb-link");
    expect(link, ".publication-breadcrumb-link rule is missing").not.toBe("");
    expect(link).toContain("min-width: 44px");
    expect(link).toContain("min-height: 44px");
  });
});

describe("article reading navigation", () => {
  it("links signed-in readers to Feed and guests to the publication, with Topics available to both", () => {
    expect(postRoute).toContain('aria-label="Reading navigation"');
    expect(postRoute).toContain('href={session === null ?');
    expect(postRoute).toContain(': "/feed"}');
    expect(postRoute).toContain('href="/topics" prefetch={false}');
    expect(postRoute).not.toContain('aria-label="Breadcrumb"');
    expect(cssBlock(css, ".article-reading-nav a")).toContain("min-height: 44px");
  });
});
