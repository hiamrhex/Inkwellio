/**
 * Reader-facing social services: follows, preferences, feed and comments.
 *
 * All authorization is evaluated here from durable rows, never from a client
 * flag. Drafts and trashed posts are invisible except to their author.
 */
import { sql, type SQL } from "drizzle-orm";
import {
  forbidden,
  notFound,
  queryable,
  row,
  rows,
  toDate,
  toNumber,
  validation,
  type Executor,
} from "@/modules/publications";

export type Visibility = "public" | "followers_only";
export type FeedTab = "for_you" | "following" | "latest";

export interface PublicationFollowView {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly followerCount: number;
}

export interface ReaderPreferencesView {
  readonly topicSlugs: readonly string[];
  readonly defaultTab: FeedTab;
}

interface PostAccessRow {
  readonly post_id: string;
  readonly publication_id: string;
  readonly owner_id: string;
  readonly status: "draft" | "published" | "deleted";
  readonly visibility: Visibility;
  readonly body_markdown: string | null;
}

function textArray(values: readonly string[]): SQL {
  const escaped = values.map((value) => `'${value.replace(/'/g, "''")}'`).join(",");
  return sql.raw(`ARRAY[${escaped}]::text[]`);
}

function dateOf(value: unknown): Date {
  return toDate(value) ?? new Date(0);
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function assertUuid(value: string): void {
  if (!isUuid(value)) throw notFound();
}

async function publicationByHandle(
  executor: Executor,
  handle: string,
): Promise<{ id: string; ownerId: string; name: string; slug: string }> {
  const found = await row<{ id: string; owner_id: string; name: string; slug: string }>(
    queryable(executor),
    sql`select id, owner_id, name, slug from publications where slug = ${handle}`,
  );
  if (!found) throw notFound();
  return { id: found.id, ownerId: found.owner_id, name: found.name, slug: found.slug };
}

async function followerCount(executor: Executor, publicationId: string): Promise<number> {
  const found = await row<{ n: string | number }>(
    queryable(executor),
    sql`select count(*)::int as n from publication_follows where publication_id = ${publicationId}`,
  );
  return toNumber(found?.n ?? 0);
}

/** Idempotent follow. A writer cannot follow their own publication. */
export async function followPublication(
  executor: Executor,
  userId: string,
  handle: string,
): Promise<{ following: true; followerCount: number }> {
  assertUuid(userId);
  const publication = await publicationByHandle(executor, handle);
  if (publication.ownerId === userId) {
    throw validation();
  }
  await queryable(executor).execute(sql`
    insert into publication_follows (follower_user_id, publication_id)
    values (${userId}, ${publication.id})
    on conflict (follower_user_id, publication_id) do nothing
  `);
  return { following: true, followerCount: await followerCount(executor, publication.id) };
}

/** Idempotent unfollow. Unknown handles are NOT_FOUND; unfollowing twice is fine. */
export async function unfollowPublication(
  executor: Executor,
  userId: string,
  handle: string,
): Promise<{ following: false; followerCount: number }> {
  assertUuid(userId);
  const publication = await publicationByHandle(executor, handle);
  await queryable(executor).execute(sql`
    delete from publication_follows
    where follower_user_id = ${userId} and publication_id = ${publication.id}
  `);
  return { following: false, followerCount: await followerCount(executor, publication.id) };
}

export async function listFollowing(
  executor: Executor,
  userId: string,
  limit = 20,
  cursor?: string,
): Promise<{ publications: readonly PublicationFollowView[]; nextCursor: string | null }> {
  assertUuid(userId);
  const bounded = Math.min(Math.max(1, Math.trunc(limit)), 50);
  const found = await rows<{
    id: string;
    name: string;
    slug: string;
    follower_count: string | number;
  }>(
    queryable(executor),
    sql`
      select p.id, p.name, p.slug,
        (select count(*)::int from publication_follows f2 where f2.publication_id = p.id) as follower_count
      from publication_follows f
      join publications p on p.id = f.publication_id
      where f.follower_user_id = ${userId}
        and (${cursor ?? null}::text is null or p.slug > ${cursor ?? null})
      order by p.slug asc
      limit ${bounded + 1}
    `,
  );
  const hasMore = found.length > bounded;
  const page = found.slice(0, bounded);
  return {
    publications: page.map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      followerCount: toNumber(p.follower_count),
    })),
    nextCursor: hasMore ? (page.at(-1)?.slug ?? null) : null,
  };
}

export async function isFollowing(
  executor: Executor,
  userId: string | null,
  publicationId: string,
): Promise<boolean> {
  if (userId === null) return false;
  const found = await row<{ id: string }>(
    queryable(executor),
    sql`select id from publication_follows where follower_user_id = ${userId} and publication_id = ${publicationId}`,
  );
  return found !== undefined;
}

export interface PublicationReaderView {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly ownerId: string;
  readonly followerCount: number;
  readonly isFollowing: boolean;
}

/**
 * Header data for `/p/[handle]`: real follower count, viewer follow state and
 * the owner id (so the page can say "Your publication" instead of a Follow
 * button, and so comment deletion rules can be shown to the right reader).
 */
export async function getPublicationReaderView(
  executor: Executor,
  publicationId: string,
  actorId: string | null,
): Promise<PublicationReaderView> {
  assertUuid(publicationId);
  const isFollowingExpr = actorId
    ? sql`exists (
        select 1 from publication_follows f
        where f.publication_id = pu.id and f.follower_user_id = ${actorId}
      )`
    : sql`false`;
  const found = await row<{
    id: string;
    name: string;
    slug: string;
    owner_id: string;
    follower_count: string | number;
    is_following: boolean | string;
  }>(
    queryable(executor),
    sql`
      select pu.id, pu.name, pu.slug, pu.owner_id,
             (select count(*)::int from publication_follows f where f.publication_id = pu.id) as follower_count,
             ${isFollowingExpr} as is_following
      from publications pu
      where pu.id = ${publicationId}::uuid
    `,
  );
  if (!found) throw notFound();
  return {
    id: found.id,
    name: found.name,
    slug: found.slug,
    ownerId: found.owner_id,
    followerCount: toNumber(found.follower_count),
    isFollowing: found.is_following === true || found.is_following === "true",
  };
}

const FEED_TABS: readonly FeedTab[] = ["for_you", "following", "latest"];

export function parseFeedTab(value: string | undefined): FeedTab {
  if (value === undefined || value === "") return "for_you";
  if (!FEED_TABS.includes(value as FeedTab)) {
    throw validation();
  }
  return value as FeedTab;
}

export async function getReaderPreferences(
  executor: Executor,
  userId: string,
): Promise<ReaderPreferencesView> {
  assertUuid(userId);
  const found = await row<{ topic_slugs: string[] | null; default_tab: FeedTab }>(
    queryable(executor),
    sql`select topic_slugs, default_tab from reader_preferences where user_id = ${userId}`,
  );
  return {
    topicSlugs: found?.topic_slugs ?? [],
    defaultTab: found?.default_tab ?? "for_you",
  };
}

/** Curated-slug validation: never persist a topic the directory does not know. */
export async function updateReaderPreferences(
  executor: Executor,
  userId: string,
  input: { topicSlugs?: readonly string[]; defaultTab?: FeedTab },
): Promise<ReaderPreferencesView> {
  assertUuid(userId);
  const requested = [...new Set((input.topicSlugs ?? []).map((s) => s.trim().toLowerCase()))];
  if (requested.length > 12) throw validation();
  if (input.defaultTab !== undefined && !FEED_TABS.includes(input.defaultTab)) {
    throw validation();
  }

  if (requested.length > 0) {
    const valid = await rows<{ slug: string }>(
      queryable(executor),
      sql`select slug from topics where slug = any(${textArray(requested)})`,
    );
    const validSet = new Set(valid.map((t) => t.slug));
    const invalid = requested.filter((slug) => !validSet.has(slug));
    if (invalid.length > 0) throw validation();
  }

  const current = await getReaderPreferences(executor, userId);
  const tab = input.defaultTab ?? current.defaultTab;
  const slugs = input.topicSlugs === undefined ? current.topicSlugs : requested;
  await queryable(executor).execute(sql`
    insert into reader_preferences (user_id, topic_slugs, default_tab, updated_at)
    values (${userId}, ${textArray(slugs)}, ${tab}, now())
    on conflict (user_id) do update
      set topic_slugs = excluded.topic_slugs,
          default_tab = excluded.default_tab,
          updated_at = now()
  `);
  return { topicSlugs: slugs, defaultTab: tab };
}

async function postAccess(
  executor: Executor,
  postId: string,
  actorId: string | null,
): Promise<PostAccessRow> {
  assertUuid(postId);
  const found = await row<PostAccessRow>(
    queryable(executor),
    sql`
      select p.id as post_id, p.publication_id, pu.owner_id, p.status, p.visibility,
             case when p.published_revision_id is not null
                  then r.body_markdown else null end as body_markdown
      from posts p
      join publications pu on pu.id = p.publication_id
      left join post_revisions r on r.id = p.published_revision_id
      where p.id = ${postId}
    `,
  );
  if (!found) throw notFound();
  if (found.status !== "published" && found.owner_id !== actorId) {
    throw notFound();
  }
  return found;
}

async function mayReadFull(
  executor: Executor,
  post: PostAccessRow,
  actorId: string | null,
): Promise<boolean> {
  if (post.owner_id === actorId) return true;
  if (post.visibility === "public") return true;
  if (actorId === null) return false;
  return isFollowing(executor, actorId, post.publication_id);
}

export interface PublishedPostAccessView {
  readonly id: string;
  readonly publicationId: string;
  readonly publicationSlug: string;
  readonly publicationName: string;
  readonly slug: string;
  readonly title: string;
  readonly publishedAt: Date;
  readonly visibility: Visibility;
  readonly locked: boolean;
  readonly accessReason: "followers_only" | null;
  readonly excerpt: string;
  /** Full body only when the caller may read it; otherwise empty. */
  readonly bodyMarkdown: string;
}

/** Shared read used by public post pages, search and topic feeds. */
export async function loadPublishedPostForReader(
  executor: Executor,
  postId: string,
  actorId: string | null,
): Promise<PublishedPostAccessView> {
  const post = await postAccess(executor, postId, actorId);
  if (post.status !== "published") throw notFound();
  const publication = await row<{ slug: string; name: string }>(
    queryable(executor),
    sql`select slug, name from publications where id = ${post.publication_id}`,
  );
  if (!publication) throw notFound();
  const revision = await row<{ title: string; published_at: unknown }>(
    queryable(executor),
    sql`select title, published_at from posts p join post_revisions r on r.id = p.published_revision_id where p.id = ${postId}`,
  );
  const body = post.body_markdown ?? "";
  const allowed = await mayReadFull(executor, post, actorId);
  const excerpt = plainExcerpt(body, 240);
  return {
    id: post.post_id,
    publicationId: post.publication_id,
    publicationSlug: publication.slug,
    publicationName: publication.name,
    slug: "",
    title: revision?.title ?? "",
    publishedAt: dateOf(revision?.published_at ?? new Date()),
    visibility: post.visibility,
    locked: !allowed,
    accessReason: allowed ? null : "followers_only",
    excerpt,
    bodyMarkdown: allowed ? body : "",
  };
}

export interface CommentView {
  readonly id: string;
  readonly postId: string;
  readonly authorUserId: string;
  readonly authorName: string;
  readonly body: string;
  readonly createdAt: Date;
}

/** Plain text only. The renderer escapes it; no HTML is stored. */
export function parseCommentBody(value: unknown): string {
  if (typeof value !== "string") throw validation();
  const body = value.trim();
  if (body.length < 1 || body.length > 2000) {
    throw validation();
  }
  return body;
}

export async function listComments(
  executor: Executor,
  postId: string,
  actorId: string | null,
): Promise<{ comments: readonly CommentView[] }> {
  const post = await postAccess(executor, postId, actorId);
  if (!(await mayReadFull(executor, post, actorId))) {
    throw forbidden();
  }
  const found = await rows<{
    id: string;
    post_id: string;
    author_user_id: string;
    author_name: string;
    body: string;
    created_at: unknown;
  }>(
    queryable(executor),
    sql`
      select c.id, c.post_id, c.author_user_id, u.name as author_name, c.body, c.created_at
      from post_comments c join users u on u.id = c.author_user_id
      where c.post_id = ${postId}
      order by c.created_at asc, c.id asc
    `,
  );
  return {
    comments: found.map((c) => ({
      id: c.id,
      postId: c.post_id,
      authorUserId: c.author_user_id,
      authorName: c.author_name,
      body: c.body,
      createdAt: dateOf(c.created_at),
    })),
  };
}

export async function addComment(
  executor: Executor,
  postId: string,
  actorId: string,
  body: string,
): Promise<CommentView> {
  assertUuid(actorId);
  const post = await postAccess(executor, postId, actorId);
  if (!(await mayReadFull(executor, post, actorId))) {
    throw forbidden();
  }
  const clean = parseCommentBody(body);
  const created = await row<{
    id: string;
    post_id: string;
    author_user_id: string;
    author_name: string;
    body: string;
    created_at: unknown;
  }>(
    queryable(executor),
    sql`
      insert into post_comments (post_id, author_user_id, body)
      values (${postId}, ${actorId}, ${clean})
      returning id, post_id, author_user_id,
        (select name from users where id = ${actorId}) as author_name,
        body, created_at
    `,
  );
  if (!created) throw new Error("Comment insert returned no row");
  return {
    id: created.id,
    postId: created.post_id,
    authorUserId: created.author_user_id,
    authorName: created.author_name,
    body: created.body,
    createdAt: dateOf(created.created_at),
  };
}

export async function deleteComment(
  executor: Executor,
  postId: string,
  commentId: string,
  actorId: string,
): Promise<{ deleted: true }> {
  assertUuid(actorId);
  assertUuid(commentId);
  const post = await postAccess(executor, postId, actorId);
  const comment = await row<{ author_user_id: string }>(
    queryable(executor),
    sql`select author_user_id from post_comments where id = ${commentId} and post_id = ${postId}`,
  );
  if (!comment) throw notFound();
  if (comment.author_user_id !== actorId && post.owner_id !== actorId) {
    throw forbidden();
  }
  await queryable(executor).execute(
    sql`delete from post_comments where id = ${commentId} and post_id = ${postId}`,
  );
  return { deleted: true };
}

/** Convert markdown to a short plain-text excerpt (no HTML, no raw markup). */
export function plainExcerpt(markdown: string, max = 240): string {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_>#|\[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length <= max ? plain : `${plain.slice(0, max).trimEnd()}…`;
}

export interface FeedPostView {
  readonly id: string;
  readonly title: string;
  readonly slug: string;
  readonly excerpt: string;
  readonly publishedAt: Date;
  readonly visibility: Visibility;
  readonly locked: boolean;
  readonly accessReason: "followers_only" | null;
  readonly topics: readonly { slug: string; name: string }[];
  readonly commentCount: number;
  readonly publication: {
    readonly id: string;
    readonly name: string;
    readonly slug: string;
    readonly isFollowing: boolean;
    readonly followerCount: number;
  };
}

interface FeedRow {
  id: string;
  slug: string;
  title: string;
  body_markdown: string;
  published_at: unknown;
  visibility: Visibility;
  owner_id: string;
  publication_id: string;
  publication_name: string;
  publication_slug: string;
  is_following: boolean | string;
  follower_count: string | number;
  comment_count: string | number;
}

function cursorClause(cursor?: string): SQL {
  if (cursor === undefined) return sql`true`;
  let decoded: { publishedAt: string; postId: string };
  try {
    decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      publishedAt: string;
      postId: string;
    };
  } catch {
    throw validation();
  }
  if (!decoded || typeof decoded.publishedAt !== "string" || !isUuid(decoded.postId ?? "")) {
    throw validation();
  }
  return sql`(p.published_at, p.id) < (${decoded.publishedAt}::timestamptz, ${decoded.postId}::uuid)`;
}

export function encodeFeedCursor(publishedAt: Date, postId: string): string {
  return Buffer.from(JSON.stringify({ publishedAt: publishedAt.toISOString(), postId })).toString(
    "base64url",
  );
}

export function parseVisibility(value: unknown): Visibility {
  if (value !== "public" && value !== "followers_only") {
    throw validation();
  }
  return value;
}

/** Author-only visibility change on an existing post (any status). */
export async function updatePostVisibility(
  executor: Executor,
  postId: string,
  actorId: string,
  visibility: Visibility,
): Promise<{ id: string; visibility: Visibility }> {
  assertUuid(postId);
  assertUuid(actorId);
  const updated = await row<{ id: string; visibility: Visibility }>(
    queryable(executor),
    sql`
      update posts p set visibility = ${visibility}, updated_at = now()
      from publications pu
      where p.id = ${postId}::uuid and pu.id = p.publication_id and pu.owner_id = ${actorId}::uuid
      returning p.id, p.visibility
    `,
  );
  if (!updated) throw notFound();
  return updated;
}

/** Owner-only default for newly created posts on this publication. */
export async function updatePublicationDefaultVisibility(
  executor: Executor,
  ownerId: string,
  visibility: Visibility,
): Promise<{ defaultVisibility: Visibility }> {
  assertUuid(ownerId);
  const updated = await row<{ default_visibility: Visibility }>(
    queryable(executor),
    sql`
      update publications set default_visibility = ${visibility}, updated_at = now()
      where owner_id = ${ownerId}::uuid
      returning default_visibility
    `,
  );
  if (!updated) throw notFound();
  return { defaultVisibility: updated.default_visibility };
}

export async function getFeed(
  executor: Executor,
  options: {
    actorId: string | null;
    tab: FeedTab;
    topic?: string;
    limit: number;
    cursor?: string;
    /** Server-only filter used by `/p/[handle]`; never exposed as a query param. */
    publicationId?: string;
  },
): Promise<{ posts: readonly FeedPostView[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(1, Math.trunc(options.limit)), 50);
  const prefs = options.actorId === null
    ? { topicSlugs: [] as readonly string[], defaultTab: "for_you" as FeedTab }
    : await getReaderPreferences(executor, options.actorId);
  const topicFilter = options.topic?.trim().toLowerCase() ?? "";

  let scope: SQL;
  let personalised = false;
  if (options.tab === "following") {
    if (options.actorId === null) throw validation();
    scope = sql`exists (
      select 1 from publication_follows f
      where f.publication_id = p.publication_id and f.follower_user_id = ${options.actorId}
    )`;
  } else if (options.tab === "for_you" && (prefs.topicSlugs.length > 0 || topicFilter !== "")) {
    const slugs = topicFilter !== "" ? [topicFilter] : [...prefs.topicSlugs];
    personalised = true;
    const followedByActor = options.actorId
      ? sql`exists (
          select 1 from publication_follows f
          where f.publication_id = p.publication_id and f.follower_user_id = ${options.actorId}
        )`
      : sql`false`;
    scope = sql`(
      exists (
        select 1 from post_topics pt join topics t on t.id = pt.topic_id
        where pt.post_id = p.id and t.slug = any(${textArray(slugs)})
      )
      or ${followedByActor}
    )`;
  } else {
    scope = sql`true`;
  }

  const isFollowingPubExpr = options.actorId
    ? sql`exists (
        select 1 from publication_follows f
        where f.publication_id = pu.id and f.follower_user_id = ${options.actorId}
      )`
    : sql`false`;

  const runFeed = (scopeClause: SQL): Promise<FeedRow[]> =>
    rows<FeedRow>(
      queryable(executor),
      sql`
        select p.id, p.slug, r.title, r.body_markdown, p.published_at, p.visibility,
               pu.owner_id, pu.id as publication_id, pu.name as publication_name, pu.slug as publication_slug,
               ${isFollowingPubExpr} as is_following,
               (select count(*)::int from publication_follows f2 where f2.publication_id = pu.id) as follower_count,
               (select count(*)::int from post_comments c where c.post_id = p.id) as comment_count
        from posts p
        join publications pu on pu.id = p.publication_id
        join post_revisions r on r.id = p.published_revision_id
        where p.status = 'published' and p.deleted_at is null
          and ${scopeClause}
          and ${options.publicationId ? sql`p.publication_id = ${options.publicationId}::uuid` : sql`true`}
          and ${cursorClause(options.cursor)}
        order by p.published_at desc, p.id desc
        limit ${limit + 1}
      `,
    );

  let found = await runFeed(scope);
  // `for_you` is a preference, not a filter: an empty personalised first page
  // falls back to the latest feed instead of showing nothing.
  if (personalised && found.length === 0 && options.cursor === undefined) {
    found = await runFeed(sql`true`);
  }

  const hasMore = found.length > limit;
  const page = found.slice(0, limit);
  const posts: FeedPostView[] = [];
  for (const item of page) {
    const locked =
      item.visibility === "followers_only" &&
      item.owner_id !== options.actorId &&
      !(await isFollowing(executor, options.actorId, item.publication_id));
    const topicRows = await rows<{ slug: string; name: string }>(
      queryable(executor),
      sql`
        select t.slug, t.name from post_topics pt join topics t on t.id = pt.topic_id
        where pt.post_id = ${item.id} order by t.name asc
      `,
    );
    posts.push({
      id: item.id,
      title: item.title,
      slug: item.slug,
      excerpt: plainExcerpt(item.body_markdown ?? "", 240),
      publishedAt: dateOf(item.published_at),
      visibility: item.visibility,
      locked,
      accessReason: locked ? "followers_only" : null,
      topics: topicRows,
      commentCount: toNumber(item.comment_count),
      publication: {
        id: item.publication_id,
        name: item.publication_name,
        slug: item.publication_slug,
        isFollowing: item.is_following === true || item.is_following === "true",
        followerCount: toNumber(item.follower_count),
      },
    });
  }
  const last = page.at(-1);
  return {
    posts,
    nextCursor: hasMore && last ? encodeFeedCursor(dateOf(last.published_at), last.id) : null,
  };
}
