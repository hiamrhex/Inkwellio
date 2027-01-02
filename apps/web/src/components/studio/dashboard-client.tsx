"use client";

import { useEffect, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  normalizeHandleInput,
  slugifyHandlePreview,
} from "@/modules/publications/slug-rules";
import { formatApiFailure, requestJson, type ApiFailure } from "./api";
import type { DashboardPostSummary } from "./server-data";

export interface DashboardPublication {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
}

export interface DashboardClientProps {
  readonly publication: DashboardPublication | null;
  readonly initialPosts: readonly DashboardPostSummary[];
  readonly initialFilter?: FilterTab;
}

type FilterTab = "all" | "draft" | "published" | "deleted";

interface FeedbackNotice {
  readonly kind: "error" | "success";
  readonly message: string;
  readonly linkHref?: string;
  readonly linkLabel?: string;
}

const TAB_LABELS: ReadonlyArray<{ readonly key: FilterTab; readonly label: string }> = [
  { key: "all", label: "All" },
  { key: "draft", label: "Drafts" },
  { key: "published", label: "Published" },
  { key: "deleted", label: "Trash" },
];

const HEADING_BY_TAB: Record<FilterTab, string> = {
  all: "Posts",
  draft: "Drafts",
  published: "Published",
  deleted: "Trash",
};

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value.slice(0, 10)
    : new Intl.DateTimeFormat("en-GB", {
        day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
      }).format(date);
}

export function DashboardClient({
  publication: initialPublication,
  initialPosts,
  initialFilter = "all",
}: DashboardClientProps) {
  const router = useRouter();
  const [publication, setPublication] = useState<DashboardPublication | null>(
    initialPublication,
  );
  const [posts, setPosts] = useState<readonly DashboardPostSummary[]>(initialPosts);
  const [activeTab, setActiveTab] = useState<FilterTab>(initialFilter);
  const [prevInitialFilter, setPrevInitialFilter] = useState<FilterTab>(initialFilter);
  if (initialFilter !== prevInitialFilter) {
    setPrevInitialFilter(initialFilter);
    setActiveTab(initialFilter);
  }
  const [pubName, setPubName] = useState("");
  const [pubSlug, setPubSlug] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);
  const [notice, setNotice] = useState<FeedbackNotice | null>(null);
  const [titleQuery, setTitleQuery] = useState("");
  const [copiedPostId, setCopiedPostId] = useState<string | null>(null);

  useEffect(() => {
    if (cooldownSeconds <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  function reportFailure(res: ApiFailure) {
    if (res.status === 429) {
      setCooldownSeconds(res.retryAfterSeconds ?? 10);
    }
    setNotice({ kind: "error", message: formatApiFailure(res) });
  }

  function applyConflictVersion(postId: string, res: ApiFailure) {
    if (res.status !== 409) {
      reportFailure(res);
      return;
    }
    if (typeof res.details?.currentVersion === "number") {
      const nextVersion = res.details.currentVersion;
      const nextTitle = res.details.currentTitle;
      setPosts((current) =>
        current.map((item) =>
          item.id === postId
            ? {
                ...item,
                version: nextVersion,
                title: nextTitle ?? item.title,
              }
            : item,
        ),
      );
      setNotice({
        kind: "error",
        message: "This post changed in another session. Synced the latest version — try again.",
      });
      router.refresh();
      return;
    }
    reportFailure(res);
  }

  const previewHandle =
    normalizeHandleInput(pubSlug) ||
    slugifyHandlePreview(pubName.trim()) ||
    "your-handle";

  async function handleCreatePublication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyAction !== null || cooldownSeconds > 0) return;

    const trimmedName = pubName.trim();
    const trimmedSlug = pubSlug.trim().toLowerCase();
    if (!trimmedName) {
      setNotice({
        kind: "error",
        message: "Enter a publication name (1-80 characters).",
      });
      return;
    }

    setBusyAction("create-pub");
    setNotice(null);

    const payload: { name: string; slug?: string } = { name: trimmedName };
    if (trimmedSlug !== "") {
      payload.slug = trimmedSlug;
    }

    const res = await requestJson<{ id: string; slug: string; created: boolean }>(
      "/api/publications",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );

    setBusyAction(null);
    if (!res.ok) {
      reportFailure(res);
      return;
    }

    setPublication({
      id: res.data.id,
      slug: res.data.slug,
      name: trimmedName,
    });
    setNotice({
      kind: "success",
      message: `Created publication @${res.data.slug}.`,
    });
    router.refresh();
  }

  async function handleNewDraft() {
    if (!publication || busyAction !== null || cooldownSeconds > 0) return;
    setBusyAction("create-post");
    setNotice(null);

    const res = await requestJson<{ id: string; slug: string }>("/api/posts", {
      method: "POST",
      body: JSON.stringify({ publicationId: publication.id }),
    });

    setBusyAction(null);
    if (!res.ok) {
      reportFailure(res);
      return;
    }

    router.push(`/studio/${encodeURIComponent(res.data.id)}`);
  }

  async function handlePublish(post: DashboardPostSummary) {
    if (busyAction !== null || cooldownSeconds > 0) return;
    if (post.version === 0 && post.title.trim() === "") {
      setNotice({
        kind: "error",
        message: "Open this draft in the studio to save a title and body before publishing.",
      });
      return;
    }
    setBusyAction(`publish:${post.id}`);
    setNotice(null);

    const res = await requestJson<{ id: string; status: "published"; version: number }>(
      `/api/posts/${encodeURIComponent(post.id)}/publish`,
      {
        method: "POST",
        body: JSON.stringify({ expectedVersion: post.version }),
      },
    );

    setBusyAction(null);
    if (!res.ok) {
      applyConflictVersion(post.id, res);
      return;
    }

    setPosts((current) =>
      current.map((item) =>
        item.id === post.id
          ? {
              ...item,
              status: "published",
              version: res.data.version,
              publishedAt: item.publishedAt ?? new Date().toISOString(),
            }
          : item,
      ),
    );
    setActiveTab("published");
    setNotice({
      kind: "success",
      message: `Published "${post.title.trim() || post.slug}".`,
    });
    router.refresh();
  }

  async function handleUnpublish(post: DashboardPostSummary) {
    if (busyAction !== null || cooldownSeconds > 0) return;
    setBusyAction(`unpublish:${post.id}`);
    setNotice(null);

    const res = await requestJson<{ id: string; status: "draft"; version: number }>(
      `/api/posts/${encodeURIComponent(post.id)}/unpublish`,
      {
        method: "POST",
        body: JSON.stringify({ expectedVersion: post.version }),
      },
    );

    setBusyAction(null);
    if (!res.ok) {
      applyConflictVersion(post.id, res);
      return;
    }

    setPosts((current) =>
      current.map((item) =>
        item.id === post.id
          ? { ...item, status: "draft", version: res.data.version }
          : item,
      ),
    );
    setActiveTab("draft");
    setNotice({
      kind: "success",
      message: `Moved "${post.title.trim() || post.slug}" back to drafts.`,
    });
    router.refresh();
  }

  async function handleDelete(post: DashboardPostSummary) {
    if (busyAction !== null || cooldownSeconds > 0) return;
    setBusyAction(`delete:${post.id}`);
    setNotice(null);

    const res = await requestJson<{ id: string; status: "deleted"; version: number }>(
      `/api/posts/${encodeURIComponent(post.id)}/delete`,
      {
        method: "POST",
        body: JSON.stringify({ expectedVersion: post.version }),
      },
    );

    setBusyAction(null);
    setConfirmDeleteId(null);
    if (!res.ok) {
      applyConflictVersion(post.id, res);
      return;
    }

    setPosts((current) =>
      current.map((item) =>
        item.id === post.id
          ? { ...item, status: "deleted", version: res.data.version }
          : item,
      ),
    );
    setNotice({
      kind: "success",
      message: `Moved "${post.title.trim() || post.slug}" to trash.`,
    });
    router.refresh();
  }

  async function handleRestore(post: DashboardPostSummary) {
    if (busyAction !== null || cooldownSeconds > 0) return;
    setBusyAction(`restore:${post.id}`);
    setNotice(null);

    const res = await requestJson<{ id: string; status: "draft"; version: number }>(
      `/api/posts/${encodeURIComponent(post.id)}/restore`,
      {
        method: "POST",
        body: JSON.stringify({ expectedVersion: post.version }),
      },
    );

    setBusyAction(null);
    if (!res.ok) {
      applyConflictVersion(post.id, res);
      return;
    }

    setPosts((current) =>
      current.map((item) =>
        item.id === post.id
          ? { ...item, status: "draft", version: res.data.version }
          : item,
      ),
    );
    setActiveTab("draft");
    setNotice({
      kind: "success",
      message: `Restored "${post.title.trim() || post.slug}" to drafts.`,
      linkHref: `/studio/${encodeURIComponent(post.id)}`,
      linkLabel: "Open in studio",
    });
    router.refresh();
  }

  async function copyPostLink(post: DashboardPostSummary) {
    if (publication === null) return;
    const link = `${window.location.origin}/p/${encodeURIComponent(publication.slug)}/${encodeURIComponent(post.slug)}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedPostId(post.id);
      window.setTimeout(() => {
        setCopiedPostId((prev) => (prev === post.id ? null : prev));
      }, 2000);
    } catch {
      setNotice({ kind: "error", message: "Could not copy the link. Copy it from the View link instead." });
    }
  }

  function selectTab(tab: FilterTab) {
    setActiveTab(tab);
    setConfirmDeleteId(null);
  }

  function moveTabFocus(event: ReactKeyboardEvent<HTMLDivElement>): void {
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="tab"]')];
    const current = buttons.findIndex((button) => button === event.target);
    if (current < 0) return;

    const positions: Record<string, number> = {
      ArrowLeft: (current + buttons.length - 1) % buttons.length,
      ArrowRight: (current + 1) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    };
    const next = buttons[positions[event.key] ?? -1];
    if (!next) return;

    event.preventDefault();
    next.focus();
  }

  const statusCounts = {
    draft: posts.filter((post) => post.status === "draft").length,
    published: posts.filter((post) => post.status === "published").length,
    deleted: posts.filter((post) => post.status === "deleted").length,
  };
  const allActiveCount = statusCounts.draft + statusCounts.published;

  function countForTab(key: FilterTab): number {
    if (key === "all") return allActiveCount;
    return statusCounts[key];
  }

  const filteredPosts = posts.filter((post) => {
    const matchesTab =
      activeTab === "all" ? post.status !== "deleted" : post.status === activeTab;
    const query = titleQuery.trim().toLowerCase();
    return matchesTab && (query === "" || post.title.toLowerCase().includes(query));
  });
  const actionsLocked = busyAction !== null || cooldownSeconds > 0;

  return (
    <main
      id="main-content"
      className="workspace-main"
      style={{
        backgroundColor: "var(--bg-canvas)",
        color: "var(--text-primary)",
      }}
    >
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
        {cooldownSeconds > 0 ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-lg border px-4 py-3 text-sm"
            style={{
              backgroundColor: "var(--bg-surface2)",
              borderColor: "var(--status-amber)",
              color: "var(--text-primary)",
            }}
          >
            Write actions paused for {cooldownSeconds}s to respect rate limits.
          </div>
        ) : null}

        {notice ? (
          <div
            role={notice.kind === "error" ? "alert" : "status"}
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm"
            style={{
              backgroundColor: "var(--bg-surface2)",
              borderColor:
                notice.kind === "success"
                  ? "var(--status-live)"
                  : "var(--status-amber)",
              color: "var(--text-primary)",
            }}
          >
            <span>{notice.message}</span>
            {notice.linkHref && notice.linkLabel ? (
              <Link
                href={notice.linkHref}
                className="inline-flex min-h-[44px] items-center rounded-md border px-3 py-1.5 text-xs font-medium underline underline-offset-4 hover:opacity-85"
                style={{
                  borderColor: "var(--border-hairline)",
                  color: "var(--text-primary)",
                }}
              >
                {notice.linkLabel}
              </Link>
            ) : null}
          </div>
        ) : null}

        {publication === null ? (
          <section
            aria-labelledby="create-publication-heading"
            className="border p-6 sm:p-8"
            style={{
              backgroundColor: "var(--bg-surface1)",
              borderColor: "var(--border-hairline)",
              borderRadius: "var(--radius-card)",
              boxShadow: "var(--shadow-card)",
            }}
          >
            <h1
              id="create-publication-heading"
              className="text-2xl font-normal tracking-tight sm:text-3xl"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Create publication
            </h1>
            <p
              className="mt-2 max-w-xl text-sm leading-relaxed"
              style={{ color: "var(--text-muted)" }}
            >
              Every writer owns one independent publication on Inkwellio with a calm, permanent URL.
            </p>

            <form
              onSubmit={handleCreatePublication}
              className="mt-6 flex max-w-lg flex-col gap-5"
            >
              <div className="flex flex-col gap-1.5">
                <label htmlFor="pub-name" className="text-sm font-medium">
                  Publication name
                </label>
                <input
                  id="pub-name"
                  name="name"
                  type="text"
                  required
                  maxLength={80}
                  value={pubName}
                  onChange={(e) => setPubName(e.target.value)}
                  placeholder="Half-Space Notebook"
                  className="min-h-[44px] rounded-md border px-3.5 py-2 text-sm"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-hairline)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="pub-slug" className="text-sm font-medium">
                  Handle / slug (optional)
                </label>
                <input
                  id="pub-slug"
                  name="slug"
                  type="text"
                  maxLength={64}
                  value={pubSlug}
                  onChange={(e) => setPubSlug(e.target.value)}
                  placeholder="half-space-notebook"
                  aria-describedby="pub-slug-preview"
                  className="min-h-[44px] rounded-md border px-3.5 py-2 font-mono text-sm"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-hairline)",
                    color: "var(--text-primary)",
                  }}
                />
                <div
                  id="pub-slug-preview"
                  className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-xs"
                  style={{
                    backgroundColor: "var(--bg-surface2)",
                    borderColor: "var(--border-hairline)",
                    color: "var(--text-muted)",
                  }}
                >
                  <span>Public URL preview:</span>
                  <code className="font-mono" style={{ color: "var(--text-primary)" }}>
                    /@{previewHandle}
                  </code>
                </div>
                <span className="text-xs" style={{ color: "var(--text-faint)" }}>
                  Lowercase letters, numbers, and hyphens. Defaults cleanly from your name if left blank.
                </span>
              </div>

              <div>
                <button
                  type="submit"
                  disabled={actionsLocked}
                  className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-md px-5 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-60"
                  style={{
                    backgroundColor: "var(--btn-primary-bg)",
                    color: "var(--btn-primary-text)",
                  }}
                >
                  {busyAction === "create-pub"
                    ? "Creating..."
                    : "Create publication"}
                </button>
              </div>
            </form>
          </section>
        ) : (
          <>
            <header className="ghost-dash-header">
              <div>
                <div className="ghost-dash-title-row">
                  <h1 className="workspace-page-title">
                    {HEADING_BY_TAB[activeTab]}
                  </h1>
                  <button
                    type="button"
                    onClick={handleNewDraft}
                    disabled={actionsLocked}
                    className="workspace-header-new"
                  >
                    {busyAction === "create-post" ? "Starting…" : "New post"}
                  </button>
                </div>
                <div className="workspace-pub-meta">
                  <span className="font-mono text-xs" style={{ color: "var(--text-muted)" }}>
                    {publication.name}
                  </span>
                  <span className="font-mono text-xs" style={{ color: "var(--text-muted)" }}>
                    @{publication.slug}
                  </span>
                  <Link
                    href={`/@${encodeURIComponent(publication.slug)}`}
                    className="workspace-quiet-action"
                  >
                    View public page
                  </Link>
                  <Link href="/settings/privacy" className="workspace-quiet-action">
                    Privacy &amp; export
                  </Link>
                </div>
              </div>

              <div className="ghost-dash-toolbar">
                <div
                  role="tablist"
                  aria-label="Filter posts by lifecycle state"
                  className="ghost-filter-bar"
                  onKeyDown={moveTabFocus}
                >
                  {TAB_LABELS.map((tab) => {
                    const count = countForTab(tab.key);
                    const selected = activeTab === tab.key;
                    return (
                      <button
                        key={tab.key}
                        id={`dashboard-tab-${tab.key}`}
                        type="button"
                        role="tab"
                        data-tab={tab.key}
                        aria-selected={selected}
                        aria-controls="dashboard-posts-panel"
                        tabIndex={selected ? 0 : -1}
                        onClick={() => selectTab(tab.key)}
                        className="ghost-filter-pill"
                        data-active={selected ? "true" : undefined}
                      >
                        <span>{tab.label}</span>{" "}
                        <span className="font-mono text-xs">({count})</span>
                      </button>
                    );
                  })}
                </div>
                <div className="ghost-dash-search-wrap">
                  <label htmlFor="post-search" className="sr-only">
                    Search posts by title
                  </label>
                  <input
                    id="post-search"
                    type="search"
                    value={titleQuery}
                    onChange={(event) => setTitleQuery(event.target.value)}
                    placeholder="Search posts"
                    className="ghost-dash-search"
                  />
                  {titleQuery.trim() !== "" ? (
                    <button
                      type="button"
                      onClick={() => setTitleQuery("")}
                      className="mt-1 min-h-[44px] text-xs underline underline-offset-4"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Clear search
                    </button>
                  ) : null}
                </div>
              </div>
            </header>

            <section
              id="dashboard-posts-panel"
              role="tabpanel"
              aria-labelledby={`dashboard-tab-${activeTab}`}
              className="ghost-posts-section"
            >
              {filteredPosts.length === 0 ? (
                <div className="ghost-empty-state">
                  <h2 className="workspace-empty-title">
                    {titleQuery.trim() !== ""
                      ? "No matching posts"
                      : activeTab === "draft"
                        ? "No drafts yet"
                        : activeTab === "published"
                          ? "Nothing published yet"
                          : activeTab === "deleted"
                            ? "Trash is empty"
                            : "No active posts"}
                  </h2>
                  <p className="workspace-empty-copy" style={{ color: "var(--text-muted)" }}>
                    {titleQuery.trim() !== ""
                      ? "Try a different title or clear the search."
                      : activeTab === "deleted"
                        ? "Posts you move to trash appear here until you restore them."
                        : activeTab === "published"
                          ? "Publish a draft to make it available to readers."
                          : "Choose New post to start writing."}
                  </p>
                </div>
              ) : (
                <ul className="ghost-post-list">
                  {filteredPosts.map((post) => {
                    const isDeleted = post.status === "deleted";
                    const isPublished = post.status === "published";
                    const visibility = post.visibility ?? "public";
                    const displayTitle =
                      post.title.trim() !== "" ? post.title : "Untitled draft";
                    const dateStamp = dateLabel(post.publishedAt ?? post.updatedAt);
                    const publicPath = `/p/${encodeURIComponent(publication.slug)}/${encodeURIComponent(post.slug)}`;

                    return (
                      <li key={post.id} className="ghost-post-row">
                        <div className="min-w-0 flex-1">
                          {isDeleted ? (
                            <h2 className="ghost-post-title">{displayTitle}</h2>
                          ) : (
                            <h2 className="ghost-post-title">
                              <Link
                                href={`/studio/${encodeURIComponent(post.id)}`}
                                className="ghost-post-title-link"
                              >
                                {displayTitle}
                              </Link>
                            </h2>
                          )}

                          <div className="ghost-post-meta font-mono">
                            <span className="ghost-meta-status">
                              <span
                                aria-hidden="true"
                                className="ghost-status-dot"
                                style={{
                                  backgroundColor: isPublished
                                    ? "var(--status-live)"
                                    : post.status === "draft"
                                      ? "var(--status-amber)"
                                      : "var(--text-faint)",
                                }}
                              />
                              {post.status === "draft"
                                ? "Draft"
                                : isPublished
                                  ? "Published"
                                  : "Trash"}
                            </span>
                            <span
                              className={
                                visibility === "followers_only"
                                  ? "ghost-audience-followers"
                                  : "ghost-audience-public"
                              }
                            >
                              {visibility === "followers_only"
                                ? "Followers only"
                                : "Public"}
                            </span>
                            <time dateTime={post.publishedAt ?? post.updatedAt}>
                              {dateStamp}
                            </time>
                          </div>
                        </div>

                        <div className="ghost-row-actions">
                          {isDeleted ? (
                            <button
                              type="button"
                              disabled={actionsLocked}
                              onClick={() => handleRestore(post)}
                              className="ghost-row-btn"
                            >
                              {busyAction === `restore:${post.id}`
                                ? "Restoring..."
                                : "Restore"}
                            </button>
                          ) : (
                            <>
                              <Link
                                href={`/studio/${encodeURIComponent(post.id)}`}
                                className="ghost-row-btn"
                              >
                                Edit
                              </Link>

                              {post.status === "draft" ? (
                                <button
                                  type="button"
                                  disabled={actionsLocked}
                                  onClick={() => handlePublish(post)}
                                  className="ghost-row-btn"
                                >
                                  {busyAction === `publish:${post.id}`
                                    ? "Publishing..."
                                    : "Publish"}
                                </button>
                              ) : null}

                              {isPublished ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void copyPostLink(post)}
                                    className="ghost-row-btn"
                                    aria-live="polite"
                                  >
                                    {copiedPostId === post.id ? "Copied" : "Copy link"}
                                  </button>
                                  <Link href={publicPath} className="ghost-row-btn ghost-row-btn-muted">
                                    View
                                  </Link>
                                  <button
                                    type="button"
                                    disabled={actionsLocked}
                                    onClick={() => handleUnpublish(post)}
                                    className="ghost-row-btn ghost-row-btn-muted"
                                  >
                                    {busyAction === `unpublish:${post.id}`
                                      ? "Updating..."
                                      : "Unpublish"}
                                  </button>
                                </>
                              ) : null}

                              {confirmDeleteId === post.id ? (
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={actionsLocked}
                                    onClick={() => handleDelete(post)}
                                    className="ghost-row-btn ghost-row-btn-danger"
                                  >
                                    {busyAction === `delete:${post.id}`
                                      ? "Deleting..."
                                      : "Confirm delete"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="ghost-row-btn ghost-row-btn-muted"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={actionsLocked}
                                  onClick={() => setConfirmDeleteId(post.id)}
                                  className="ghost-row-btn ghost-row-btn-muted"
                                >
                                  Move to trash
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
