import { Suspense } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { CommentsSection } from "@/components/comments/comments-section";
import type { CommentDto } from "@/components/comments/comment-types";
import { EditorialFontReady } from "@/components/editorial-font-ready";
import { ReadingPitch } from "@/components/reading-pitch";
import { FollowButton } from "@/components/follow-button";
import { SiteShell } from "@/components/site-shell";
import { WorkspaceShell } from "@/components/workspace-shell";
import { resolveStudioSession } from "@/components/studio/server-data";
import { getDb } from "@/kernel/db";
import { isServiceError } from "@/modules/publications";
import { listComments, MarkdownRenderer } from "@/modules/posts";
import { loadReaderPost } from "@/modules/site";

/** Same full-width constrained measure as /topics, /search, and /p/[handle]. */
const PAGE_STYLE: CSSProperties = {
  width: "100%",
  maxWidth: "44rem", // 704px — ~65ch editorial reading measure
  marginInline: "auto",
  paddingInline: "clamp(1rem, 3vw, 1.5rem)",
  paddingTop: "2.5rem",
  paddingBottom: "3.5rem",
  flex: 1,
};

/**
 * Guest readers sit under the fixed 60px site header. Let the responsive
 * utility classes below supply `paddingTop`: 2.5rem on desktop, 5.75rem on
 * narrow viewports where article navigation would run under the header logo.
 */
const GUEST_PAGE_STYLE: CSSProperties = {
  ...PAGE_STYLE,
  paddingTop: undefined,
};

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]";

function dbExecutor() {
  return { kind: "db" as const, db: getDb() };
}

async function loadPostComments(
  postId: string,
  actorId: string | null,
): Promise<readonly CommentDto[]> {
  try {
    const listed = await listComments(dbExecutor(), postId, actorId);
    return listed.comments.map((comment) => ({
      id: comment.id,
      postId: comment.postId,
      authorUserId: comment.authorUserId,
      authorName: comment.authorName,
      body: comment.body,
      createdAt: comment.createdAt.toISOString(),
    }));
  } catch (error) {
    if (isServiceError(error)) return [];
    throw error;
  }
}

async function PostArticleView({
  params,
}: {
  params: Promise<{ handle: string; slug: string }>;
}) {
  const { handle, slug } = await params;
  const session = await resolveStudioSession(await headers());
  const actorId = session?.userId ?? null;
  const result = await loadReaderPost(handle, slug, actorId);

  if (result.kind === "not_found") {
    notFound();
  }
  if (result.kind === "redirect") {
    redirect(result.location);
  }

  const { publication, post, reader } = result;
  const locked = post.locked === true;
  const postPath = `/p/${publication.slug}/${post.slug}`;
  const comments = locked
    ? []
    : await loadPostComments(post.id, actorId);

  const content = (
    <main
      id="main-content"
      className={
        session === null
          ? "reader-main pt-[2.5rem] max-[960px]:pt-[5.75rem]"
          : "reader-main"
      }
      style={session === null ? GUEST_PAGE_STYLE : PAGE_STYLE}
    >
      <EditorialFontReady />
      <nav aria-label="Reading navigation" className="article-reading-nav">
        <Link
          href={session === null ? `/@${encodeURIComponent(publication.slug)}` : "/feed"}
          prefetch={false}
          className={FOCUS_RING}
        >
          <span aria-hidden="true">←</span> {session === null ? "Publication" : "Feed"}
        </Link>
        <Link href="/topics" prefetch={false} className={FOCUS_RING}>Topics</Link>
        <ReadingPitch />
      </nav>

      <article>
        <header className="article-masthead">
          <h1 className="article-headline">
            {post.title}
          </h1>
          <div className="article-byline">
            <Link
              href={`/@${encodeURIComponent(publication.slug)}`}
              prefetch={false}
              className={`py-3 -my-3 font-mono font-medium text-[var(--text-primary)] hover:underline ${FOCUS_RING}`}
            >
              {publication.name}
            </Link>
            <time
              dateTime={post.publishedAt.toISOString()}
            >
              {new Intl.DateTimeFormat("en-GB", {
                day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
              }).format(post.publishedAt)}
            </time>
            {locked ? (
              <span className="post-lock-badge">Followers only</span>
            ) : null}
          </div>
        </header>

        {locked ? (
          <div className="post-gate">
            <p className="post-gate-copy">{post.excerpt ?? ""}</p>
            <div className="post-gate-card">
              <span className="post-gate-badge">Followers only</span>
              <p className="post-gate-title">
                This post is for followers of {publication.name}.
              </p>
              <FollowButton
                publicationSlug={publication.slug}
                initialFollowing={reader.isFollowing}
                initialFollowerCount={reader.followerCount}
                isOwner={actorId !== null && actorId === reader.ownerId}
                viewerSignedIn={session !== null}
                signInNext={postPath}
                refreshOnFollow
              />
              <p className="post-gate-hint">
                Follow, then the full post appears here.
              </p>
            </div>
          </div>
        ) : (
          <div className="editorial-reading">
            <MarkdownRenderer content={post.bodyMarkdown} />
          </div>
        )}
      </article>

      <CommentsSection
        postId={post.id}
        publicationHandle={publication.slug}
        postPath={postPath}
        viewerUserId={actorId}
        publicationOwnerId={reader.ownerId}
        locked={locked}
        initialComments={comments}
      />
    </main>
  );

  if (session === null) {
    return <SiteShell minimalHeader>{content}</SiteShell>;
  }
  return <WorkspaceShell>{content}</WorkspaceShell>;
}

export default function PostPage({
  params,
}: {
  params: Promise<{ handle: string; slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main id="main-content" className="reader-main mx-auto max-w-2xl px-6 py-12" style={PAGE_STYLE}>
          <p className="text-[var(--text-muted)]">Loading post...</p>
        </main>
      }
    >
      <PostArticleView params={params} />
    </Suspense>
  );
}
