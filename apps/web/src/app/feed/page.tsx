import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/components/workspace-shell";
import {
  FeedView,
} from "@/components/feed/feed-view";
import {
  resolveFeedView,
  type FeedPostDto,
} from "@/components/feed/feed-types";
import { resolveStudioSession } from "@/components/studio/server-data";
import {
  FEED_PAGE_SIZE_DEFAULT,
  getFeed,
  getReaderPreferences,
  type FeedPostView,
} from "@/modules/posts";
import { listPublicationsForOwner } from "@/modules/publications";
import { withPublicDbTimeout } from "@/modules/search";
import { listTopics } from "@/modules/topics";

export const metadata: Metadata = {
  title: "Home · Inkwellio",
  description: "Your reading feed.",
};

function toFeedPostDto(post: FeedPostView): FeedPostDto {
  return {
    id: post.id,
    title: post.title,
    slug: post.slug,
    excerpt: post.excerpt,
    publishedAt: post.publishedAt.toISOString(),
    visibility: post.visibility,
    locked: post.locked,
    accessReason: post.accessReason,
    topics: post.topics,
    commentCount: post.commentCount,
    publication: post.publication,
  };
}

function FeedFallback() {
  return (
    <main id="main-content" className="feed-main">
      <p className="feed-status" aria-live="polite">
        Loading your feed…
      </p>
    </main>
  );
}

type FeedQuery = { tab?: string | string[]; topic?: string | string[] };

async function loadFeedScreenData(userId: string, query: FeedQuery) {
  return withPublicDbTimeout(async (executor) => {
    const preferences = await getReaderPreferences(executor, userId);
    const view = resolveFeedView(query.tab, query.topic, preferences.defaultTab);
    const [feed, owned, topics] = await Promise.all([
      getFeed(executor, {
        actorId: userId,
        tab: view.tab,
        topic: view.topic || undefined,
        limit: FEED_PAGE_SIZE_DEFAULT,
      }),
      listPublicationsForOwner(executor, { userId }),
      listTopics(executor),
    ]);
    return { preferences, feed, owned, topics, view };
  });
}

async function FeedScreen({ searchParams }: { searchParams: Promise<FeedQuery> }) {
  const query = await searchParams;
  const session = await resolveStudioSession(await headers());
  if (session === null) {
    const params = new URLSearchParams();
    for (const key of ["tab", "topic"] as const) {
      if (typeof query[key] === "string") params.set(key, query[key]);
    }
    if (params.size === 0) redirect("/sign-in?next=%2Ffeed");
    redirect(`/sign-in?next=${encodeURIComponent("/feed?" + params.toString())}`);
  }

  let loaded: Awaited<ReturnType<typeof loadFeedScreenData>> | null = null;
  try {
    loaded = await loadFeedScreenData(session.userId, query);
  } catch {
    loaded = null;
  }

  if (loaded === null) {
    return (
      <WorkspaceShell activePath="/feed">
        <main id="main-content" className="feed-main">
          <header className="feed-header">
            <div>
              <p className="feed-eyebrow">Reading</p>
              <h1 className="feed-title">Home</h1>
            </div>
          </header>
          <p className="feed-status" role="status">
            Your feed is temporarily unavailable. Please try again shortly.
          </p>
        </main>
      </WorkspaceShell>
    );
  }

  return (
    <WorkspaceShell activePath="/feed">
      <FeedView
        initialPosts={loaded.feed.posts.map(toFeedPostDto)}
        initialNextCursor={loaded.feed.nextCursor}
        initialTab={loaded.view.tab}
        initialTopic={loaded.view.topic}
        preferences={{
          topicSlugs: loaded.preferences.topicSlugs,
          defaultTab: loaded.preferences.defaultTab,
        }}
        topics={loaded.topics.map((topic) => ({
          slug: topic.slug,
          name: topic.name,
        }))}
        ownPublicationSlug={loaded.owned[0]?.slug ?? null}
      />
    </WorkspaceShell>
  );
}

export default function FeedPage({ searchParams }: { searchParams: Promise<FeedQuery> }) {
  return (
    <Suspense fallback={<FeedFallback />}>
      <FeedScreen searchParams={searchParams} />
    </Suspense>
  );
}
