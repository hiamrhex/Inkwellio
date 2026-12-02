import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/components/workspace-shell";
import {
  FeedView,
} from "@/components/feed/feed-view";
import type {
  FeedPostDto,
  FeedTabDto,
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

async function loadFeedScreenData(userId: string) {
  return withPublicDbTimeout(async (executor) => {
    const preferences = await getReaderPreferences(executor, userId);
    const [feed, owned, topics] = await Promise.all([
      getFeed(executor, {
        actorId: userId,
        tab: preferences.defaultTab,
        limit: FEED_PAGE_SIZE_DEFAULT,
      }),
      listPublicationsForOwner(executor, { userId }),
      listTopics(executor),
    ]);
    return { preferences, feed, owned, topics };
  });
}

async function FeedScreen() {
  const session = await resolveStudioSession(await headers());
  if (session === null) {
    redirect("/sign-in?next=%2Ffeed");
  }

  let loaded: Awaited<ReturnType<typeof loadFeedScreenData>> | null = null;
  try {
    loaded = await loadFeedScreenData(session.userId);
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

  const initialTab: FeedTabDto = loaded.preferences.defaultTab;

  return (
    <WorkspaceShell activePath="/feed">
      <FeedView
        initialPosts={loaded.feed.posts.map(toFeedPostDto)}
        initialNextCursor={loaded.feed.nextCursor}
        initialTab={initialTab}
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

export default function FeedPage() {
  return (
    <Suspense fallback={<FeedFallback />}>
      <FeedScreen />
    </Suspense>
  );
}
