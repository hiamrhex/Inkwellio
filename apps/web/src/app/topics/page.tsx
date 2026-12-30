import { Suspense } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { ReadingPitch } from "@/components/reading-pitch";
import { ReaderChrome } from "@/components/reader-chrome";
import { ScoresStrip } from "@/components/scores/scores-strip";
import { getScoresSnapshot } from "@/modules/scores";
import { withPublicDbTimeout } from "@/modules/search";
import { listTopics } from "@/modules/topics";

/**
 * The root layout's `<body>` is a flex column. With `mx-auto` alone, a flex
 * item is shrink-wrapped instead of stretched, which collapsed this page to the
 * width of its longest word (~200px) on desktop. An explicit width restores a
 * full-width track that the 56rem directory measure then constrains.
 */
const PAGE_STYLE: CSSProperties = {
  width: "100%",
  maxWidth: "56rem", // 896px
  marginInline: "auto",
  paddingInline: "clamp(1rem, 3vw, 1.5rem)",
  paddingTop: "var(--reader-top-spacing, 5.75rem)",
  paddingBottom: "3.5rem",
  flex: 1,
};

function loadDirectory() {
  return withPublicDbTimeout((executor) => listTopics(executor, { includeLatestPublicTitle: true }))
    .catch(() => null);
}

async function TopicsDirectoryView({ directory }: { directory: ReturnType<typeof loadDirectory> }) {
  const scoresPromise = getScoresSnapshot();
  const topics = await directory;

  if (topics === null) {
    return (
      <main id="main-content" className="reader-main mx-auto px-6 py-12" style={PAGE_STYLE}>
        <header className="topics-header">
          <h1 className="topics-title">Topics</h1>
          <p className="topics-subtitle">Curated football writing channels</p>
        </header>
        <p role="alert" className="topics-empty">
          Topics are temporarily unavailable. Please try again shortly.
        </p>
      </main>
    );
  }

  const activeTopics = topics.filter((topic) => topic.publishedCount > 0);
  const quietTopics = topics.filter((topic) => topic.publishedCount === 0);

  return (
    <main id="main-content" className="reader-main reading-topics" style={PAGE_STYLE}>
      <header className="topics-header">
        <div>
          <h1 className="topics-title">Topics</h1>
          <p className="topics-subtitle">Explore football writing by subject.</p>
        </div>
        <ReadingPitch />
      </header>

      {activeTopics.length === 0 ? (
        <p role="status" className="topics-empty">There are no posts organized by topic yet.</p>
      ) : (
        <section aria-labelledby="topics-with-posts">
          <h2 id="topics-with-posts" className="topics-section-title">Sections</h2>
          <ul className="topics-grid">
          {activeTopics.map((topic) => (
            <li key={topic.id}>
              <Link
                href={`/topics/${encodeURIComponent(topic.slug)}`}
                prefetch={false}
                className="topic-card"
              >
                <span className="reading-topic-copy">
                  <span className="topic-card-name">{topic.name}</span>
                  {topic.latestPublicTitle ? (
                    <span className="reading-topic-headline">{topic.latestPublicTitle}</span>
                  ) : null}
                </span>
                <span className="topic-card-count">
                  {topic.publishedCount} {topic.publishedCount === 1 ? "post" : "posts"}
                </span>
              </Link>
            </li>
          ))}
          </ul>
        </section>
      )}
      {quietTopics.length > 0 ? (
        <details className="topics-quiet">
          <summary>Topics without posts ({quietTopics.length})</summary>
          <ul className="topics-grid">
            {quietTopics.map((topic) => (
              <li key={topic.id}>
                <Link href={`/topics/${encodeURIComponent(topic.slug)}`} prefetch={false} className="topic-card">
                  <span className="topic-card-name">{topic.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <Suspense>
        <DirectoryScores snapshot={scoresPromise} />
      </Suspense>
    </main>
  );
}

async function DirectoryScores({ snapshot }: { snapshot: ReturnType<typeof getScoresSnapshot> }) {
  return <ScoresStrip snapshot={await snapshot} />;
}

export default function TopicsPage() {
  return (
    <Suspense
      fallback={
        <main id="main-content" className="reader-main mx-auto px-6 py-12" style={PAGE_STYLE}>
          <p role="status" className="topics-empty">Loading topics...</p>
        </main>
      }
    >
      <TopicsScreen />
    </Suspense>
  );
}

async function TopicsScreen() {
  await connection();
  // The public directory and the reader session can load independently.
  const directory = loadDirectory();
  return (
    <ReaderChrome activePath="/topics">
      <Suspense
        fallback={
          <main id="main-content" className="reader-main mx-auto px-6 py-12" style={PAGE_STYLE}>
            <p role="status" className="topics-empty">Loading topics...</p>
          </main>
        }
      >
        <TopicsDirectoryView directory={directory} />
      </Suspense>
    </ReaderChrome>
  );
}
