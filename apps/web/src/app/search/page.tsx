import { Suspense } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { ReaderChrome } from "@/components/reader-chrome";
import { resolveStudioSession } from "@/components/studio/server-data";
import type { FeedCursor } from "@/modules/posts";
import {
  SEARCH_QUERY_MAX_LENGTH,
  parseSearchQuery,
  searchPublishedPosts,
  withPublicDbTimeout,
  type SearchPage as SearchPageData,
} from "@/modules/search";

/** Same full-width constrained measure as /topics. */
const PAGE_STYLE: CSSProperties = {
  width: "100%",
  maxWidth: "44rem", // 704px
  marginInline: "auto",
  paddingInline: "clamp(1rem, 3vw, 1.5rem)",
  paddingTop: "var(--reader-top-spacing, 5.75rem)",
  paddingBottom: "3.5rem",
  flex: 1,
};

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]";

function dateLabel(value: Date): string {
  return Number.isNaN(value.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-GB", {
        day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
      }).format(value);
}

async function Breadcrumb() {
  const session = await resolveStudioSession(await headers());
  return (
    <nav aria-label="Breadcrumb" className="publication-breadcrumb">
      <Link
        href={session ? "/feed" : "/"}
        prefetch={false}
        className={`publication-breadcrumb-link ${FOCUS_RING}`}
      >
        {session ? "Read" : "Home"}
      </Link>
      <span className="publication-breadcrumb-sep" aria-hidden="true">
        /
      </span>
      <Link
        href="/topics"
        prefetch={false}
        className={`publication-breadcrumb-link ${FOCUS_RING}`}
      >
        Topics
      </Link>
      <span className="publication-breadcrumb-sep" aria-hidden="true">
        /
      </span>
      <span aria-current="page" className="publication-breadcrumb-current">
        Search
      </span>
    </nav>
  );
}

function parseCursor(after?: string, afterId?: string): FeedCursor | undefined {
  if (!after || !afterId) {
    return undefined;
  }
  const publishedAt = new Date(after);
  if (Number.isNaN(publishedAt.getTime())) {
    return undefined;
  }
  return { publishedAt, postId: afterId };
}

async function SearchResultsView({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    topic?: string;
    after?: string;
    afterId?: string;
  }>;
}) {
  const params = await searchParams;
  const rawQuery = params.q ?? "";
  const topicSlug = params.topic?.trim() || undefined;
  const clearFilterHref = `/search${
    rawQuery.trim() !== "" ? `?q=${encodeURIComponent(rawQuery)}` : ""
  }`;

  let results: SearchPageData | undefined;
  let errorMessage: string | undefined;

  if (rawQuery.trim() !== "") {
    try {
      const validated = parseSearchQuery(rawQuery);
      const cursor = parseCursor(params.after, params.afterId);
      results = await withPublicDbTimeout((executor) =>
        searchPublishedPosts(executor, {
          query: validated,
          topicSlug,
          cursor,
        }),
      );
    } catch {
      errorMessage = `Enter 1-${SEARCH_QUERY_MAX_LENGTH} valid characters to search published posts.`;
    }
  }

  return (
    <main id="main-content" className="reader-main mx-auto max-w-2xl px-6 py-12" style={PAGE_STYLE}>
      <Breadcrumb />
      <header
        className="mb-8 pb-6"
        style={{ borderBottom: "1px solid var(--border-hairline)" }}
      >
        <h1
          className="text-3xl font-normal tracking-tight text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-display)" }}
        >
          Search
        </h1>
        <form method="GET" action="/search" className="mt-4 flex gap-2">
          <input
            type="search"
            name="q"
            defaultValue={rawQuery}
            maxLength={SEARCH_QUERY_MAX_LENGTH}
            placeholder="Search published posts..."
            aria-label="Search published posts"
            className={`min-h-[44px] flex-1 rounded-md px-3.5 py-2 text-sm ${FOCUS_RING}`}
            style={{
              backgroundColor: "var(--bg-surface1)",
              color: "var(--text-primary)",
              border: "1px solid var(--border-hairline)",
            }}
          />
          {topicSlug ? <input type="hidden" name="topic" value={topicSlug} /> : null}
          <button
            type="submit"
            className={`min-h-[44px] min-w-[44px] cursor-pointer rounded-md px-4 py-2 text-sm font-medium transition-opacity hover:opacity-90 ${FOCUS_RING}`}
            style={{
              backgroundColor: "var(--btn-primary-bg)",
              color: "var(--btn-primary-text)",
            }}
          >
            Search
          </button>
        </form>
      </header>

      {topicSlug ? (
        <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-[var(--text-muted)]">
          <span>
            Filtered to topic <span className="font-mono">#{topicSlug}</span>
          </span>
          <Link
            href={clearFilterHref}
            prefetch={false}
            className={`underline underline-offset-4 hover:opacity-80 ${FOCUS_RING}`}
          >
            Clear filter
          </Link>
        </p>
      ) : null}

      {errorMessage ? (
        <p role="alert" className="text-sm text-[var(--text-muted)]">{errorMessage}</p>
      ) : results === undefined ? (
        <p className="text-sm text-[var(--text-muted)]">
          Search across published posts by title or body.
        </p>
      ) : results.items.length === 0 ? (
        <p className="text-[var(--text-muted)]">
          No published posts matched &ldquo;{results.query}&rdquo;.
        </p>
      ) : (
        <>
          <p role="status" className="mb-4 text-sm text-[var(--text-muted)]">
            Showing {results.items.length} {results.items.length === 1 ? "result" : "results"} for
            &ldquo;{results.query}&rdquo;{topicSlug ? ` in #${topicSlug}` : ""}.
          </p>
          <ul className="space-y-6">
            {results.items.map((item) => (
              <li
                key={item.id}
                className="pb-4"
                style={{ borderBottom: "1px solid var(--border-hairline)" }}
              >
                <div className="feed-card-meta">
                  <Link
                    href={`/@${encodeURIComponent(item.publicationSlug)}`}
                    prefetch={false}
                    className={`feed-publication ${FOCUS_RING}`}
                  >
                    {item.publicationName}
                  </Link>
                  <time className="feed-date" dateTime={item.publishedAt.toISOString()}>
                    {dateLabel(item.publishedAt)}
                  </time>
                </div>
                <h2 className="feed-card-title">
                  <Link
                    href={`/@${encodeURIComponent(item.publicationSlug)}/${encodeURIComponent(item.slug)}`}
                    prefetch={false}
                    className={`feed-card-link ${FOCUS_RING}`}
                  >
                    {item.title}
                  </Link>
                </h2>
                <p className="feed-excerpt">{item.excerpt}</p>
              </li>
            ))}
          </ul>

          {results.nextCursor !== null ? (
            <div className="mt-8">
              <Link
                href={`/search?q=${encodeURIComponent(results.query)}${topicSlug ? `&topic=${encodeURIComponent(topicSlug)}` : ""}&after=${encodeURIComponent(results.nextCursor.publishedAt.toISOString())}&afterId=${encodeURIComponent(results.nextCursor.postId)}`}
                prefetch={false}
                className={`inline-flex min-h-[44px] items-center text-sm font-medium text-[var(--text-primary)] hover:underline ${FOCUS_RING}`}
              >
                Next results
              </Link>
            </div>
          ) : null}
        </>
      )}
    </main>
  );
}

export default function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    topic?: string;
    after?: string;
    afterId?: string;
  }>;
}) {
  return (
    <Suspense
      fallback={
        <main id="main-content" className="reader-main mx-auto max-w-2xl px-6 py-12" style={PAGE_STYLE}>
          <p className="text-[var(--text-muted)]">Loading search...</p>
        </main>
      }
    >
      <ReaderChrome activePath="/search">
        <Suspense
          fallback={
            <main id="main-content" className="reader-main mx-auto max-w-2xl px-6 py-12" style={PAGE_STYLE}>
              <p className="text-[var(--text-muted)]">Loading search...</p>
            </main>
          }
        >
          <SearchResultsView searchParams={searchParams} />
        </Suspense>
      </ReaderChrome>
    </Suspense>
  );
}
