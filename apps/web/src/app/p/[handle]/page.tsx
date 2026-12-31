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

function dateLabel(value: Date): string {
  return Number.isNaN(value.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-GB", {
        day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
      }).format(value);
}

function PublicationBreadcrumb({ handle }: { handle: string }) {
  return (
    <nav aria-label="Breadcrumb" className="publication-breadcrumb">
      <Link
        href="/"
        prefetch={false}
        className={`publication-breadcrumb-link ${FOCUS_RING}`}
      >
        Home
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
      <span className="publication-breadcrumb-sep" aria-hidden="true">
        /
      </span>
      <span aria-current="page" className="publication-breadcrumb-current">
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
      className="reader-main mx-auto max-w-2xl"
      style={isSignedIn ? WORKSPACE_PAGE_STYLE : PAGE_STYLE}
    >
      <PublicationBreadcrumb handle={publication.slug} />
      <header className="publication-masthead">
        <h1 className="publication-masthead-title">{publication.name}</h1>
        <div className="publication-masthead-meta">
          <p className="publication-masthead-handle">@{publication.slug}</p>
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
        <ul className="publication-post-list">
          {posts.map((item) => (
            <li key={item.id} className="publication-post-item">
              <time
                dateTime={item.publishedAt.toISOString()}
                className="publication-post-date"
              >
                {dateLabel(item.publishedAt)}
              </time>
              <div className="publication-post-main">
                <Link
                  href={`/p/${encodeURIComponent(publication.slug)}/${encodeURIComponent(item.slug)}`}
                  prefetch={false}
                  className={`publication-post-title ${FOCUS_RING}`}
                >
                  {item.title}
                </Link>
                {(item.commentCount > 0 || item.visibility === "followers_only") && (
                  <div className="publication-post-meta">
                    {item.visibility === "followers_only" ? (
                      <span className="post-lock-badge">Followers only</span>
                    ) : null}
                    {item.commentCount > 0 && <span className="font-mono text-xs text-[var(--text-faint)]">
                      {item.commentCount}{" "}
                      {item.commentCount === 1 ? "comment" : "comments"}
                    </span>}
                  </div>
                )}
                <p className="publication-post-excerpt">{item.excerpt}</p>
              </div>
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
        <main id="main-content" className="reader-main mx-auto max-w-2xl px-6 py-12" style={PAGE_STYLE}>
          <p className="text-[var(--text-muted)]">Loading publication...</p>
        </main>
      }
    >
      <PublicationFeedView params={params} />
    </Suspense>
  );
}
