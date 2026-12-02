import { getDb } from "@/kernel/db";
import {
  getFeed,
  getPublicationReaderView,
  FEED_PAGE_SIZE_DEFAULT,
  type Executor,
  type FeedPostView,
  type PublishedPostContent,
  type PublicationReaderView,
} from "@/modules/posts";
import type { PublicationSummary } from "@/modules/publications";
import { getCachedPost } from "./cached-reads";
import {
  loadPublicPost,
  loadPublicPublicationFeed,
  type PublicReadOptions,
} from "./public-reads";

/**
 * Reader-aware public reads (WP9 Step 2).
 *
 * The shared `"use cache"` entry never sees a reader id. Public posts stay
 * cached exactly as before; a `followers_only` post is re-resolved live for the
 * signed-in reader, so a follower's unlocked body can never be served to the
 * next visitor. Locked reads keep only the plain-text excerpt produced by the
 * single enforcement point in `modules/posts`.
 */

export type ReaderPostResult =
  | { readonly kind: "not_found" }
  | { readonly kind: "redirect"; readonly location: string }
  | {
      readonly kind: "ok";
      readonly publication: PublicationSummary;
      readonly post: PublishedPostContent;
      readonly reader: PublicationReaderView;
    };

export type ReaderPublicationFeedResult =
  | { readonly kind: "not_found" }
  | { readonly kind: "redirect"; readonly location: string }
  | {
      readonly kind: "ok";
      readonly publication: PublicationSummary;
      readonly posts: readonly FeedPostView[];
      readonly reader: PublicationReaderView;
    };

function defaultExecutor(): Executor {
  return { kind: "db", db: getDb() };
}

/**
 * Loads a post for a specific reader.
 *
 * 1. Public post -> the cached entry is safe for everyone, so return it.
 * 2. Locked post + signed-in reader -> re-resolve without the cache. The
 *    author or a follower receives the full body; everyone else receives the
 *    same locked preview plus the gate.
 * 3. Anonymous reader -> the cached locked preview is already the ceiling.
 */
export async function loadReaderPost(
  handle: string,
  slug: string,
  actorId: string | null,
  options?: PublicReadOptions,
): Promise<ReaderPostResult> {
  const cached = await getCachedPost(handle, slug);
  if (cached.kind !== "ok") {
    return cached;
  }

  let resolved = cached;
  if (cached.post.locked === true && actorId !== null) {
    const live = await loadPublicPost(handle, slug, { ...options, actorId });
    if (live.kind !== "ok") {
      return live;
    }
    resolved = live;
  }

  const executor = options?.executor ?? defaultExecutor();
  const reader = await getPublicationReaderView(
    executor,
    resolved.publication.id,
    actorId,
  );

  return {
    kind: "ok",
    publication: resolved.publication,
    post: resolved.post,
    reader,
  };
}

/** Publication header + first page, with per-post visibility for this reader. */
export async function loadPublicationFeedForReader(
  handle: string,
  actorId: string | null,
  options?: PublicReadOptions,
): Promise<ReaderPublicationFeedResult> {
  const pageSize = options?.pageSize ?? FEED_PAGE_SIZE_DEFAULT;
  const base = await loadPublicPublicationFeed(handle, options);
  if (base.kind !== "ok") {
    return base;
  }

  const executor = options?.executor ?? defaultExecutor();
  const [feed, reader] = await Promise.all([
    getFeed(executor, {
      actorId,
      tab: "latest",
      limit: pageSize,
      publicationId: base.publication.id,
    }),
    getPublicationReaderView(executor, base.publication.id, actorId),
  ]);

  return {
    kind: "ok",
    publication: base.publication,
    posts: feed.posts,
    reader,
  };
}
