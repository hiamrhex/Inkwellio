import { sql } from "drizzle-orm";
import {
  notFound,
  pgCode,
  queryable,
  requireActor,
  rows,
  toDate,
  validation,
  type Actor,
  type Executor,
  type Queryable,
} from "@/modules/publications";
import { isOwner } from "./service/ownership";
import type { Visibility } from "./service/social";

/**
 * Read paths for posts.
 *
 * Two invariants drive this file:
 *
 * 1. A feed row is a *published* post. `status = 'published'` is tied by
 *    `posts_published_pointer_check` to a non-null `published_revision_id`, and
 *    by `posts_published_at_check` to a non-null `published_at`, so the feed can
 *    always join the exact revision the pointer names. `deleted_at IS NULL` is
 *    redundant against the status CHECK and stated anyway: a feed query must not
 *    depend on a future author remembering that equivalence.
 * 2. A caller who may not see a post learns nothing about it. A draft read by a
 *    stranger, and a missing id, and a malformed id all throw the same
 *    argument-less `notFound()` — identical code and identical message.
 */

/** Raw columns with the `posts`/`publications` join, in Postgres spelling. */
type PostRow = {
  id: string;
  slug: string;
  status: "draft" | "published" | "deleted";
  visibility: Visibility;
  published_revision_id: string | null;
  published_at: unknown;
  deleted_at: unknown;
  owner_id: string;
};

/** What a read returns. Deliberately metadata only: revision content is a
 * separate fetch, so a feed never pulls 100 KB bodies it will not render. */
export type Post = {
  readonly id: string;
  readonly slug: string;
  readonly status: "draft" | "published" | "deleted";
  readonly visibility: Visibility;
  readonly publishedRevisionId: string | null;
  readonly publishedAt: Date | null;
  readonly deletedAt: Date | null;
};

/** One row in the writer's dashboard read model, already owner-scoped. */
export type OwnerPostSummary = {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly status: "draft" | "published" | "deleted";
  readonly visibility: Visibility;
  readonly version: number;
  readonly updatedAt: Date;
  readonly publishedAt: Date | null;
};

export type OwnerPostStatusCounts = {
  readonly draft: number;
  readonly published: number;
  readonly deleted: number;
};

/** Publicly readable post with its active published revision content. */
export type PublishedPostContent = {
  readonly id: string;
  readonly publicationId: string;
  readonly publicationSlug: string;
  readonly publicationName: string;
  readonly slug: string;
  readonly title: string;
  readonly bodyMarkdown: string;
  readonly publishedAt: Date;
  /** Set for followers-only posts read by a non-follower. */
  readonly locked?: boolean;
  readonly accessReason?: "followers_only" | null;
  readonly excerpt?: string;
};

/** Keyset cursor: the `(published_at, id)` tuple of the last row on the page. */
export type FeedCursor = {
  readonly publishedAt: Date;
  readonly postId: string;
};

export type FeedItem = {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly publishedAt: Date;
};

export type FeedPage = {
  readonly posts: readonly FeedItem[];
  readonly nextCursor: FeedCursor | null;
};

export const FEED_PAGE_SIZE_DEFAULT = 20;
export const FEED_PAGE_SIZE_MAX = 50;

/** Postgres uuid text form. A malformed id must be NOT_FOUND, not a 22P02
 * driver error that reaches the HTTP boundary as a 500 and leaks the column
 * type. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/**
 * One page of the published feed for a publication, newest first.
 *
 * `(published_at, id)` is both the ORDER BY and the cursor comparison, so a
 * page boundary can never skip or repeat a row even when many posts share a
 * timestamp. `posts_publication_feed_idx` is the matching partial index;
 * `posts_feed_idx` is the same ordering across all publications.
 *
 * Exhaustion: a full page returns a cursor; a short page (including an empty
 * one) returns `null`. A caller that happens to fill the final page therefore
 * makes one more request and receives zero rows.
 */
export async function fetchPublishedPage(
  executor: Executor,
  publicationId: string,
  cursor?: FeedCursor,
  pageSize: number = FEED_PAGE_SIZE_DEFAULT,
): Promise<FeedPage> {
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > FEED_PAGE_SIZE_MAX) {
    throw validation(`pageSize must be an integer between 1 and ${FEED_PAGE_SIZE_MAX}`);
  }
  if (cursor !== undefined) {
    if (!(cursor.publishedAt instanceof Date) || Number.isNaN(cursor.publishedAt.getTime())) {
      throw validation("cursor.publishedAt must be a valid Date");
    }
    if (!isUuid(cursor.postId)) throw validation("cursor.postId must be a UUID");
  }

  // A malformed publication id cannot name a feed. An empty page says that
  // without turning a user-supplied path segment into a 500.
  if (!isUuid(publicationId)) return { posts: [], nextCursor: null };

  const q: Queryable = queryable(executor);
  const after =
    cursor === undefined
      ? sql``
      : sql`AND (p.published_at, p.id) < (${cursor.publishedAt}, ${cursor.postId})`;

  let found: Array<{
    id: string;
    slug: string;
    title: string;
    published_at: unknown;
  }>;
  try {
    found = await rows<{
      id: string;
      slug: string;
      title: string;
      published_at: unknown;
    }>(
      q,
      sql`
        SELECT p.id, p.slug, r.title, p.published_at
          FROM posts p
          JOIN post_revisions r
            ON r.id = p.published_revision_id
           AND r.post_id = p.id
         WHERE p.publication_id = ${publicationId}
           AND p.status = 'published'
           AND p.deleted_at IS NULL
           AND p.published_at IS NOT NULL
           ${after}
         ORDER BY p.published_at DESC, p.id DESC
         LIMIT ${pageSize}
      `,
    );
  } catch (error) {
    // The publication id is validated above, so 22P02 here can only come from
    // the cursor; treat it as an empty page rather than a 500.
    if (pgCode(error) === "22P02") return { posts: [], nextCursor: null };
    throw error;
  }

  const posts: FeedItem[] = found.map((row) => {
    const publishedAt = toDate(row.published_at);
    if (publishedAt === null) {
      // `posts_published_at_check` guarantees this cannot happen for a
      // published row; failing loudly beats emitting a null cursor.
      throw new Error("A published feed row has no published_at");
    }
    return { id: row.id, slug: row.slug, title: row.title, publishedAt };
  });

  const last = posts.at(-1);
  const nextCursor: FeedCursor | null =
    last === undefined || posts.length < pageSize
      ? null
      : { publishedAt: last.publishedAt, postId: last.id };

  return { posts, nextCursor };
}

/**
 * Read one post, with the full visibility matrix in one place.
 *
 * Allowed:
 *  1. owner, `draft`            -> returns the post
 *  2. owner, `published`        -> returns the post
 *  3. signed-in stranger, `published` -> returns the post
 *  4. anonymous, `published`    -> returns the post
 * Denied with the same NOT_FOUND as a missing row:
 *  5. stranger or anonymous, `draft` or `deleted`
 *     missing uuid
 *     malformed uuid
 *
 * The decision reads `posts.status` and the row's real owner. It does not
 * count revisions: a draft that has been explicitly saved has revision rows,
 * and treating "has a revision" as "is published" would expose it.
 */
export async function getPostById(
  executor: Executor,
  postId: string,
  actor: Actor,
): Promise<Post> {
  if (!isUuid(postId)) throw notFound();

  const q: Queryable = queryable(executor);

  let found: PostRow[];
  try {
    found = await rows<PostRow>(
      q,
      sql`
        SELECT p.id,
               p.slug,
               p.status,
               p.visibility,
               p.published_revision_id,
               p.published_at,
               p.deleted_at,
               pub.owner_id
          FROM posts p
          JOIN publications pub ON pub.id = p.publication_id
         WHERE p.id = ${postId}
      `,
    );
  } catch (error) {
    if (pgCode(error) === "22P02") throw notFound();
    throw error;
  }

  const row = found[0];
  if (row === undefined) throw notFound();

  const isPubliclyVisible =
    row.status === "published" && row.deleted_at === null && row.published_at !== null;

  if (!isOwner(actor, row.owner_id) && !isPubliclyVisible) throw notFound();

  return {
    id: row.id,
    slug: row.slug,
    status: row.status,
    visibility: row.visibility,
    publishedRevisionId: row.published_revision_id,
    publishedAt: toDate(row.published_at),
    deletedAt: toDate(row.deleted_at),
  };
}

/**
 * Owner-scoped dashboard read model: every lifecycle state of the actor's
 * posts, joined to the mutable draft state in the posts module. The owner
 * predicate lives in the query so a stranger cannot read another writer's
 * summaries even if a caller forgets a publication lookup.
 */
export async function listOwnerPostSummaries(
  executor: Executor,
  actor: Actor,
): Promise<OwnerPostSummary[]> {
  const user = requireActor(actor);
  const q: Queryable = queryable(executor);
  const found = await rows<{
    id: string;
    slug: string;
    title: string | null;
    status: "draft" | "published" | "deleted";
    visibility: Visibility;
    version: unknown;
    updated_at: unknown;
    published_at: unknown;
  }>(
    q,
    sql`
      SELECT p.id,
             p.slug,
             d.title,
             p.status,
             p.visibility,
             d.version,
             COALESCE(d.updated_at, p.updated_at) AS updated_at,
             p.published_at
        FROM posts p
        JOIN publications pub ON pub.id = p.publication_id
        LEFT JOIN draft_state d ON d.post_id = p.id
       WHERE pub.owner_id = ${user.userId}
       ORDER BY p.updated_at DESC, p.id DESC
    `,
  );

  return found.map((row) => {
    const updatedAt = toDate(row.updated_at);
    if (updatedAt === null) {
      throw new Error("A post summary row has no updated_at");
    }
    const version =
      row.version === null || row.version === undefined ? 0 : Number(row.version);
    if (!Number.isFinite(version)) {
      throw new Error("Expected a numeric draft version");
    }
    return {
      id: row.id,
      slug: row.slug,
      title: row.title ?? "",
      status: row.status,
      visibility: row.visibility,
      version,
      updatedAt,
      publishedAt: toDate(row.published_at),
    };
  });
}

/**
 * Owner-scoped post counts by lifecycle state for settings. Any state other
 * than published or deleted counts as draft, matching the settings summary.
 */
export async function countOwnerPostsByStatus(
  executor: Executor,
  actor: Actor,
): Promise<OwnerPostStatusCounts> {
  const user = requireActor(actor);
  const q: Queryable = queryable(executor);
  const found = await rows<{ status: string; count: unknown }>(
    q,
    sql`
      SELECT p.status, COUNT(*)::bigint AS count
        FROM posts p
        JOIN publications pub ON pub.id = p.publication_id
       WHERE pub.owner_id = ${user.userId}
       GROUP BY p.status
    `,
  );

  let draft = 0;
  let published = 0;
  let deleted = 0;
  for (const row of found) {
    const count = Number(row.count);
    if (!Number.isFinite(count)) throw new Error("Expected a numeric post count");
    if (row.status === "published") published += count;
    else if (row.status === "deleted") deleted += count;
    else draft += count;
  }
  return { draft, published, deleted };
}

/** The coordinates WP4 needs to purge every cached page a post can appear on. */
export type PostCacheTarget = {
  readonly postId: string;
  readonly publicationSlug: string;
  readonly postSlug: string;
};

/**
 * Resolve a post's cache coordinates for its owner, in any status.
 *
 * WP4 tags cached pages with `publication:<pub>`, `publication-feed:<pub>`,
 * `post:<pub>:<slug>` and `post-id:<id>`. A mutating route must purge exactly
 * those tags after the write commits, so it needs the slugs — which the
 * lifecycle results do not carry. This read is deliberately status-agnostic:
 * a delete or unpublish still has to invalidate the address the post *had*.
 *
 * Returns `undefined` rather than throwing for a missing, malformed, or
 * unowned post: the caller always follows with a service call that produces
 * the correct 404/403, and this read must not become an oracle of its own.
 */
export async function getPostCacheTarget(
  executor: Executor,
  postId: string,
  actor: Actor,
): Promise<PostCacheTarget | undefined> {
  if (!isUuid(postId)) return undefined;

  const q: Queryable = queryable(executor);

  let found: Array<{
    id: string;
    slug: string;
    publication_slug: string;
    owner_id: string;
  }>;
  try {
    found = await rows<{
      id: string;
      slug: string;
      publication_slug: string;
      owner_id: string;
    }>(
      q,
      sql`
        SELECT p.id,
               p.slug,
               pub.slug AS publication_slug,
               pub.owner_id
          FROM posts p
          JOIN publications pub ON pub.id = p.publication_id
         WHERE p.id = ${postId}
      `,
    );
  } catch (error) {
    if (pgCode(error) === "22P02") return undefined;
    throw error;
  }

  const row = found[0];
  if (row === undefined || !isOwner(actor, row.owner_id)) return undefined;

  return {
    postId: row.id,
    publicationSlug: row.publication_slug,
    postSlug: row.slug,
  };
}

/**
 * Public read of a single published post with its published revision content.
 *
 * Strictly enforces `status = 'published' AND deleted_at IS NULL AND published_at IS NOT NULL`
 * and joins `post_revisions` on `(published_revision_id, post_id)` so drafts,
 * deleted posts, and unreferenced revisions can never leak to public readers.
 */
export async function getPublishedPostById(
  executor: Executor,
  postId: string,
): Promise<PublishedPostContent | undefined> {
  if (!isUuid(postId)) return undefined;

  const q: Queryable = queryable(executor);

  type PublishedRow = {
    id: string;
    publication_id: string;
    publication_slug: string;
    publication_name: string;
    slug: string;
    title: string;
    body_markdown: string;
    published_at: unknown;
  };

  let found: PublishedRow[];
  try {
    found = await rows<PublishedRow>(
      q,
      sql`
        SELECT p.id,
               p.publication_id,
               pub.slug AS publication_slug,
               pub.name AS publication_name,
               p.slug,
               r.title,
               r.body_markdown,
               p.published_at
          FROM posts p
          JOIN publications pub
            ON pub.id = p.publication_id
          JOIN post_revisions r
            ON r.id = p.published_revision_id
           AND r.post_id = p.id
         WHERE p.id = ${postId}
           AND p.status = 'published'
           AND p.deleted_at IS NULL
           AND p.published_at IS NOT NULL
         LIMIT 1
      `,
    );
  } catch (error) {
    if (pgCode(error) === "22P02") return undefined;
    throw error;
  }

  const hit = found[0];
  if (hit === undefined) return undefined;

  const publishedAt = toDate(hit.published_at);
  if (publishedAt === null) {
    throw new Error("A published post row has no published_at");
  }

  return {
    id: hit.id,
    publicationId: hit.publication_id,
    publicationSlug: hit.publication_slug,
    publicationName: hit.publication_name,
    slug: hit.slug,
    title: hit.title,
    bodyMarkdown: hit.body_markdown,
    publishedAt,
  };
}
