import { Suspense } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ReaderChrome } from "@/components/reader-chrome";
import { resolveStudioSession } from "@/components/studio/server-data";
import type { FeedCursor } from "@/modules/posts";
import { withPublicDbTimeout } from "@/modules/search";
import { fetchTopicPublishedPage, normalizeTopicSlug } from "@/modules/topics";

/** Same full-width constrained measure as /topics and /search. */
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

async function Breadcrumb({ topicName }: { topicName?: string }) {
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
      {topicName ? (
        <>
          <span className="publication-breadcrumb-sep" aria-hidden="true">
            /
          </span>
          <span aria-current="page" className="publication-breadcrumb-current">
            {topicName}
          </span>
        </>
      ) : null}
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

async function TopicFeedView({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ after?: string; afterId?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const normalized = normalizeTopicSlug(slug);
  if (normalized === undefined) {
    notFound();
  }
  if (slug !== normalized) {
    redirect(`/topics/${encodeURIComponent(normalized)}`);
  }

  let page: Awaited<ReturnType<typeof fetchTopicPublishedPage>>;
  try {
    const cursor = parseCursor(query.after, query.afterId);
    page = await withPublicDbTimeout((executor) =>
      fetchTopicPublishedPage(executor, normalized, cursor),
    );
  } catch {
    return (
      <main id="main-content" className="reader-main mx-auto max-w-2xl px-6 py-12" style={PAGE_STYLE}>
        <Breadcrumb />
        <p role="alert" className="text-[var(--text-muted)]">Topic feed is temporarily unavailable.</p>
      </main>
    );
  }

  if (page === undefined) {
    notFound();
  }

  const { topic, posts, nextCursor } = page;
  return (
    <main id="main-content" className="reader-main mx-auto max-w-2xl px-6 py-12" style={PAGE_STYLE}>
      <Breadcrumb topicName={topic.name} />
      <header
        className="mb-8 pb-4"
        style={{ borderBottom: "1px solid var(--border-hairline)" }}
      >
        <h1
          className="text-3xl font-normal tracking-tight text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-display)" }}
        >
          {topic.name}
        </h1>
      </header>

      {posts.length === 0 ? (
        <p role="status" className="text-[var(--text-muted)]">No published posts in this topic yet.</p>
      ) : (
        <ul className="space-y-6">
          {posts.map((post) => (
            <li
              key={post.id}
              className="pb-4"
              style={{ borderBottom: "1px solid var(--border-hairline)" }}
            >
              <div className="feed-card-meta">
                <Link href={`/@${encodeURIComponent(post.publicationSlug)}`} prefetch={false} className={`feed-publication ${FOCUS_RING}`}>
                  {post.publicationName}
                </Link>
                <time className="feed-date" dateTime={post.publishedAt.toISOString()}>
                  {post.publishedAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}
                </time>
              </div>
              <h2 className="feed-card-title">
                <Link
                  href={`/@${encodeURIComponent(post.publicationSlug)}/${encodeURIComponent(post.slug)}`}
                  prefetch={false}
                  className={`feed-card-link ${FOCUS_RING}`}
                >
                  {post.title}
                </Link>
              </h2>
            </li>
          ))}
        </ul>
      )}

      {nextCursor !== null ? (
        <div className="mt-8">
          <Link
            href={`/topics/${encodeURIComponent(topic.slug)}?after=${encodeURIComponent(nextCursor.publishedAt.toISOString())}&afterId=${encodeURIComponent(nextCursor.postId)}`}
            prefetch={false}
            className={`inline-flex min-h-[44px] items-center text-sm font-medium text-[var(--text-primary)] hover:underline ${FOCUS_RING}`}
          >
            Older posts
          </Link>
        </div>
      ) : null}
    </main>
  );
}

export default function TopicDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ after?: string; afterId?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main id="main-content" className="reader-main mx-auto max-w-2xl px-6 py-12" style={PAGE_STYLE}>
          <p role="status" className="text-[var(--text-muted)]">Loading topic...</p>
        </main>
      }
    >
      <ReaderChrome activePath="/topics">
        <Suspense
          fallback={
            <main id="main-content" className="reader-main mx-auto max-w-2xl px-6 py-12" style={PAGE_STYLE}>
              <p role="status" className="text-[var(--text-muted)]">Loading topic...</p>
            </main>
          }
        >
          <TopicFeedView params={params} searchParams={searchParams} />
        </Suspense>
      </ReaderChrome>
    </Suspense>
  );
}
