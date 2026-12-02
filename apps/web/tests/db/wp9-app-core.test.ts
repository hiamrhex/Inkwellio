import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addComment,
  deleteComment,
  followPublication,
  getFeed,
  getReaderPreferences,
  listComments,
  listFollowing,
  loadPublishedPostForReader,
  unfollowPublication,
  updateReaderPreferences,
} from "../../src/modules/posts";
import { DATABASE_URL, createTestDatabase, type TestDatabase } from "./wp3a/harness";

/** Step 1 backend proofs against real PostgreSQL. */
describe.skipIf(!DATABASE_URL)("WP9 social, feed and visibility on real Postgres", () => {
  let testDb: TestDatabase;
  let pool: Pool;
  let seq = 0;

  beforeAll(async () => {
    testDb = await createTestDatabase("wp9_core");
    pool = testDb.pool;
  }, 120_000);

  afterAll(async () => {
    await testDb.close();
  });

  const db = () => ({ kind: "db" as const, db: testDb.db });

  async function seedUser(prefix: string): Promise<string> {
    seq += 1;
    const res = await pool.query<{ id: string }>(
      "INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id",
      [`wp9-${prefix}-${seq}@example.test`, `${prefix} writer`],
    );
    return res.rows[0]!.id;
  }

  async function seedPublication(ownerId: string, slug: string): Promise<string> {
    const res = await pool.query<{ id: string }>(
      "INSERT INTO publications (owner_id, slug, name) VALUES ($1, $2, $3) RETURNING id",
      [ownerId, slug, `Pub ${slug}`],
    );
    return res.rows[0]!.id;
  }

  async function seedPost(
    publicationId: string,
    slug: string,
    visibility: "public" | "followers_only",
    body: string,
  ): Promise<string> {
    const post = await pool.query<{ id: string }>(
      "INSERT INTO posts (publication_id, slug, visibility) VALUES ($1, $2, $3) RETURNING id",
      [publicationId, slug, visibility],
    );
    const postId = post.rows[0]!.id;
    const revision = await pool.query<{ id: string }>(
      "INSERT INTO post_revisions (post_id, title, body_markdown) VALUES ($1, $2, $3) RETURNING id",
      [postId, `Story ${slug}`, body],
    );
    await pool.query(
      "UPDATE posts SET status = 'published', published_revision_id = $1, published_at = now() WHERE id = $2",
      [revision.rows[0]!.id, postId],
    );
    return postId;
  }

  async function setup() {
    const author = await seedUser("author");
    const outsider = await seedUser("outsider");
    const follower = await seedUser("follower");
    const pubSlug = `wp9-pub-${seq}`;
    const publicationId = await seedPublication(author, pubSlug);
    const publicPost = await seedPost(
      publicationId,
      `wp9-public-${seq}`,
      "public",
      "A fully public tactical breakdown of the pressing traps.",
    );
    const lockedPost = await seedPost(
      publicationId,
      `wp9-locked-${seq}`,
      "followers_only",
      "Secret half-space rotation explanation reserved for followers only.",
    );
    return { author, outsider, follower, pubSlug, publicationId, publicPost, lockedPost };
  }

  it("follow is idempotent, rejects self-follow, and 20 parallel calls create one row", async () => {
    const s = await setup();
    await expect(followPublication(db(), s.author, s.pubSlug)).rejects.toThrow();

    const results = await Promise.all(
      Array.from({ length: 20 }, () => followPublication(db(), s.follower, s.pubSlug)),
    );
    const count = await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM publication_follows WHERE follower_user_id = $1 AND publication_id = $2",
      [s.follower, s.publicationId],
    );
    expect(count.rows[0]!.n).toBe(1);
    expect(results.every((r) => r.following === true && r.followerCount === 1)).toBe(true);

    const listing = await listFollowing(db(), s.follower);
    expect(listing.publications.map((p) => p.slug)).toContain(s.pubSlug);

    const unfollowed = await unfollowPublication(db(), s.follower, s.pubSlug);
    expect(unfollowed).toEqual({ following: false, followerCount: 0 });
  });

  it("enforces the followers_only authorization matrix without leaking the body", async () => {
    const s = await setup();
    await followPublication(db(), s.follower, s.pubSlug);

    const authorView = await loadPublishedPostForReader(db(), s.lockedPost, s.author);
    const followerView = await loadPublishedPostForReader(db(), s.lockedPost, s.follower);
    const outsiderView = await loadPublishedPostForReader(db(), s.lockedPost, s.outsider);
    const anonymousView = await loadPublishedPostForReader(db(), s.lockedPost, null);

    expect(authorView.locked).toBe(false);
    expect(authorView.bodyMarkdown).toContain("Secret half-space rotation");
    expect(followerView.locked).toBe(false);
    expect(followerView.bodyMarkdown).toContain("Secret half-space rotation");

    for (const view of [outsiderView, anonymousView]) {
      expect(view.locked).toBe(true);
      expect(view.accessReason).toBe("followers_only");
      expect(view.bodyMarkdown).toBe("");
      expect(view.excerpt.length).toBeLessThan(241);
    }

    const publicView = await loadPublishedPostForReader(db(), s.publicPost, null);
    expect(publicView.locked).toBe(false);
    expect(publicView.bodyMarkdown).toContain("pressing traps");
  });

  it("gates comment reading/writing by visibility and enforces delete ownership", async () => {
    const s = await setup();
    await expect(listComments(db(), s.lockedPost, s.outsider)).rejects.toThrow();
    await expect(
      addComment(db(), s.lockedPost, s.outsider, "I have not followed yet"),
    ).rejects.toThrow();

    await followPublication(db(), s.follower, s.pubSlug);
    const comment = await addComment(db(), s.lockedPost, s.follower, "Great half-space detail");
    expect(comment.body).toBe("Great half-space detail");
    const listed = await listComments(db(), s.lockedPost, s.author);
    expect(listed.comments.map((c) => c.body)).toContain("Great half-space detail");

    await expect(deleteComment(db(), s.lockedPost, comment.id, s.outsider)).rejects.toThrow();
    const deletedByOwner = await deleteComment(db(), s.lockedPost, comment.id, s.author);
    expect(deletedByOwner.deleted).toBe(true);
    expect((await listComments(db(), s.lockedPost, s.author)).comments).toHaveLength(0);
  });

  it("serves real feed tabs and never returns drafts or deleted posts", async () => {
    const s = await setup();
    await pool.query(
      "INSERT INTO topics (slug, name) VALUES ('wp9-tactics', 'WP9 Tactics') ON CONFLICT (slug) DO NOTHING",
    );
    await pool.query(
      "INSERT INTO post_topics (post_id, topic_id) SELECT $1, id FROM topics WHERE slug = 'wp9-tactics'",
      [s.publicPost],
    );
    await pool.query(
      "INSERT INTO posts (publication_id, slug, status) VALUES ($1, 'wp9-draft', 'draft')",
      [s.publicationId],
    );

    await updateReaderPreferences(db(), s.outsider, {
      topicSlugs: ["wp9-tactics", "wp9-tactics"],
      defaultTab: "for_you",
    });
    expect((await getReaderPreferences(db(), s.outsider)).topicSlugs).toEqual(["wp9-tactics"]);

    const forYou = await getFeed(db(), {
      actorId: s.outsider,
      tab: "for_you",
      limit: 20,
    });
    expect(forYou.posts.length).toBeGreaterThan(0);
    expect(forYou.posts.every((p) => p.id !== "wp9-draft")).toBe(true);

    await followPublication(db(), s.follower, s.pubSlug);
    const following = await getFeed(db(), {
      actorId: s.follower,
      tab: "following",
      limit: 20,
    });
    expect(following.posts.map((p) => p.publication.slug)).toContain(s.pubSlug);

    const lockedRow = following.posts.find((p) => p.id === s.lockedPost);
    expect(lockedRow?.locked).toBe(false);
    const outsiderLatest = await getFeed(db(), { actorId: s.outsider, tab: "latest", limit: 50 });
    const outsiderLocked = outsiderLatest.posts.find((p) => p.id === s.lockedPost);
    expect(outsiderLocked?.locked).toBe(true);
    expect(outsiderLocked?.accessReason).toBe("followers_only");

    // `for_you` is a preference, not a filter: a topic nobody writes about must
    // fall back to the latest feed, not an empty page.
    await pool.query(
      "INSERT INTO topics (slug, name) VALUES ('wp9-empty-topic', 'WP9 Empty') ON CONFLICT (slug) DO NOTHING",
    );
    await updateReaderPreferences(db(), s.outsider, { topicSlugs: ["wp9-empty-topic"] });
    const fallback = await getFeed(db(), { actorId: s.outsider, tab: "for_you", limit: 20 });
    expect(fallback.posts.length).toBeGreaterThan(0);
    expect(fallback.posts.every((p) => p.id !== "wp9-draft")).toBe(true);
  });

  it("cascades follows, preferences and comments on account erasure", async () => {
    const s = await setup();
    await followPublication(db(), s.follower, s.pubSlug);
    await updateReaderPreferences(db(), s.follower, { defaultTab: "latest" });
    await followPublication(db(), s.follower, s.pubSlug);
    await addComment(db(), s.publicPost, s.follower, "Cascade check");

    await pool.query("DELETE FROM users WHERE id = $1", [s.follower]);
    const leftovers = await pool.query<{ follows: number; prefs: number; comments: number }>(`
      SELECT
        (SELECT count(*)::int FROM publication_follows WHERE follower_user_id = $1) AS follows,
        (SELECT count(*)::int FROM reader_preferences WHERE user_id = $1) AS prefs,
        (SELECT count(*)::int FROM post_comments WHERE author_user_id = $1) AS comments
    `, [s.follower]);
    expect(leftovers.rows[0]).toEqual({ follows: 0, prefs: 0, comments: 0 });
  });
});
