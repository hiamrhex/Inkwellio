import { Suspense } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { FollowButton } from "@/components/follow-button";
import { SiteShell } from "@/components/site-shell";
import { WorkspaceShell } from "@/components/workspace-shell";
import { resolveStudioSession } from "@/components/studio/server-data";
import { loadPublicationFeedForReader } from "@/modules/site";

/** Same full-width constrained measure as /topics and /search. */
const PAGE_STYLE: CSSProperties = {
  width: "100%",
  maxWidth: "44rem", // 704px
  marginInline: "auto",
  paddingInline: "clamp(1rem, 3vw, 1.5rem)",
  paddingTop: "5.75rem",
  paddingBottom: "3.5rem",
  flex: 1,
};

const WORKSPACE_PAGE_STYLE: CSSProperties = {
  width: "100%",
  maxWidth: "44rem",
  marginInline: "auto",
  paddingBottom: "3.5rem",
  flex: 1,
};

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]";

function PublicationBreadcrumb({ handle }: { handle: string }) {
  return (
    <nav
      aria-label="Breadcrumb"
      className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--text-muted)]"
    >
      <Link
        href="/"
        prefetch={false}
        className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-2 hover:text-[var(--text-primary)] hover:underline ${FOCUS_RING}`}
      >
        Home
      </Link>
      <span aria-hidden="true">/</span>
      <Link
        href="/topics"
        prefetch={false}
        className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-2 hover:text-[var(--text-primary)] hover:underline ${FOCUS_RING}`}
      >
        Topics
      </Link>
      <span aria-hidden="true">/</span>
      <span aria-current="page" className="text-[var(--text-primary)]">
        @{handle}
      </span>
    </nav>
  );
}

async function PublicationFeedView({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const session = await resolveStudioSession(await headers());
  const actorId = session?.userId ?? null;
  const result = await loadPublicationFeedForReader(handle, actorId);

  if (result.kind === "not_found") {
    notFound();
  }
  if (result.kind === "redirect") {
    redirect(result.location);
  }

  const { publication, posts, reader } = result;
  const isOwner = actorId !== null && actorId === reader.ownerId;
  const isSignedIn = session !== null;

  const content = (
    <main
      id="main-content"
      className="mx-auto max-w-2xl"
      style={isSignedIn ? WORKSPACE_PAGE_STYLE : PAGE_STYLE}
    >
      <PublicationBreadcrumb handle={publication.slug} />
      <header
        className="mb-8 pb-5"
        style={{ borderBottom: "1px solid var(--border-hairline)" }}
      >
        <h1
          className="text-3xl font-normal tracking-tight text-[var(--text-primary)] sm:text-4xl"
          style={{ fontFamily: "var(--font-display)", lineHeight: 1.1 }}
        >
          {publication.name}
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-3">
          <p className="font-mono text-sm text-[var(--text-faint)]">
            @{publication.slug}
          </p>
          <FollowButton
            publicationSlug={publication.slug}
            initialFollowing={reader.isFollowing}
            initialFollowerCount={reader.followerCount}
            isOwner={isOwner}
            viewerSignedIn={isSignedIn}
            signInNext={`/p/${publication.slug}`}
            size="compact"
          />
        </div>
      </header>

      {posts.length === 0 ? (
        <p className="text-[var(--text-muted)]">No published posts yet.</p>
      ) : (
        <ul className="space-y-6">
          {posts.map((item) => (
            <li
              key={item.id}
              className="pb-5"
              style={{ borderBottom: "1px solid var(--border-hairline)" }}
            >
              <Link
                href={`/p/${encodeURIComponent(publication.slug)}/${encodeURIComponent(item.slug)}`}
                prefetch={false}
                className={`inline-flex min-h-[44px] items-center text-xl font-normal text-[var(--text-primary)] hover:underline ${FOCUS_RING}`}
                style={{ fontFamily: "var(--font-display)" }}
              >
                {item.title}
              </Link>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <time
                  dateTime={item.publishedAt.toISOString()}
                  className="font-mono text-xs text-[var(--text-faint)]"
                >
                  {item.publishedAt.toISOString().slice(0, 10)}
                </time>
                {item.visibility === "followers_only" ? (
                  <span className="post-lock-badge">Followers only</span>
                ) : null}
                <span className="font-mono text-xs text-[var(--text-faint)]">
                  {item.commentCount}{" "}
                  {item.commentCount === 1 ? "comment" : "comments"}
                </span>
              </div>
              <p
                className="mt-2 max-w-[65ch] text-[0.9375rem] leading-relaxed text-[var(--text-muted)]"
                style={{ fontFamily: "var(--font-serif)" }}
              >
                {item.excerpt}
              </p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );

  if (!isSignedIn) {
    return <SiteShell>{content}</SiteShell>;
  }
  return <WorkspaceShell>{content}</WorkspaceShell>;
}

export default function PublicationPage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main id="main-content" className="mx-auto max-w-2xl px-6 py-12" style={PAGE_STYLE}>
          <p className="text-[var(--text-muted)]">Loading publication...</p>
        </main>
      }
    >
      <PublicationFeedView params={params} />
    </Suspense>
  );
}
