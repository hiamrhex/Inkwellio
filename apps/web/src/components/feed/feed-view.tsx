"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Link from "next/link";
import { ReadingPitch } from "@/components/reading-pitch";
import {
  FEED_TABS,
  resolveFeedView,
  type FeedPostDto,
  type FeedPreferencesDto,
  type FeedTabDto,
  type FeedTopicDto,
} from "./feed-types";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]";

interface FeedViewProps {
  readonly initialPosts: readonly FeedPostDto[];
  readonly initialNextCursor: string | null;
  readonly initialTopic?: string;
  readonly initialTab: FeedTabDto;
  readonly preferences: FeedPreferencesDto;
  readonly topics: readonly FeedTopicDto[];
  readonly ownPublicationSlug: string | null;
}

interface FeedResponse {
  readonly posts: readonly FeedPostDto[];
  readonly nextCursor: string | null;
}

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value.slice(0, 10)
    : new Intl.DateTimeFormat("en-GB", {
        day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
      }).format(date);
}

export function FeedView({
  initialPosts,
  initialNextCursor,
  initialTab,
  initialTopic = "",
  preferences,
  topics,
  ownPublicationSlug,
}: FeedViewProps) {
  const [tab, setTab] = useState<FeedTabDto>(initialTab);
  const [topic, setTopic] = useState(initialTopic);
  const viewVersion = useRef(0);
  const [posts, setPosts] = useState<readonly FeedPostDto[]>(initialPosts);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [followState, setFollowState] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      initialPosts.map((post) => [post.publication.slug, post.publication.isFollowing]),
    ),
  );
  const [pendingFollow, setPendingFollow] = useState<Record<string, boolean>>({});
  const [tuneOpen, setTuneOpen] = useState(false);
  const [savedPreferences, setSavedPreferences] =
    useState<FeedPreferencesDto>(preferences);
  const [draftTopics, setDraftTopics] = useState<readonly string[]>(
    preferences.topicSlugs,
  );
  const [draftTab, setDraftTab] = useState<FeedTabDto>(preferences.defaultTab);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const tuneToggleRef = useRef<HTMLButtonElement>(null);
  const tunePanelRef = useRef<HTMLElement>(null);
  const tuneCloseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!tuneOpen) return undefined;
    tuneCloseRef.current?.focus();

    const panel = tunePanelRef.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeSettings();
        return;
      }
      if (event.key !== "Tab" || panel === null) return;

      const focusable = [
        ...panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (
        event.shiftKey &&
        (document.activeElement === first || !panel.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tuneOpen]);

  function openSettings(): void {
    setDraftTopics(savedPreferences.topicSlugs);
    setDraftTab(savedPreferences.defaultTab);
    setSavedNotice(false);
    setSaveError(false);
    setTuneOpen(true);
  }

  function closeSettings(): void {
    setTuneOpen(false);
    tuneToggleRef.current?.focus();
  }

  const selectedTopics = useMemo(
    () => new Set(draftTopics),
    [draftTopics],
  );

  async function fetchFeed(
    nextTab: FeedTabDto,
    nextTopic: string,
    cursor?: string,
  ): Promise<void> {
    const version = viewVersion.current;
    const params = new URLSearchParams({ tab: nextTab, limit: "20" });
    if (nextTopic !== "") params.set("topic", nextTopic);
    if (cursor !== undefined) params.set("cursor", cursor);

    const response = await fetch(`/api/feed?${params.toString()}`, {
      cache: "no-store",
      credentials: "same-origin",
      headers: { accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error("Feed unavailable");
    }
    const data = (await response.json()) as FeedResponse;
    if (version !== viewVersion.current) return;
    setPosts((current) => (cursor === undefined ? data.posts : [...current, ...data.posts]));
    setNextCursor(data.nextCursor);
    setFollowState((current) => {
      const next = { ...current };
      for (const post of data.posts) {
        if (next[post.publication.slug] === undefined) {
          next[post.publication.slug] = post.publication.isFollowing;
        }
      }
      return next;
    });
  }

  async function reload(nextTab: FeedTabDto, nextTopic: string): Promise<void> {
    const version = ++viewVersion.current;
    setLoading(true);
    setError(null);
    try {
      await fetchFeed(nextTab, nextTopic);
    } catch {
      if (version !== viewVersion.current) return;
      setError("We could not load that view. Try again in a moment.");
    } finally {
      if (version === viewVersion.current) setLoading(false);
    }
  }

  function changeView(nextTab: FeedTabDto, nextTopic: string) {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", nextTab);
    if (nextTopic) url.searchParams.set("topic", nextTopic);
    else url.searchParams.delete("topic");
    window.history.pushState(null, "", url);
    setTab(nextTab);
    setTopic(nextTopic);
    void reload(nextTab, nextTopic);
  }

  const restoreView = useEffectEvent(() => {
    const params = new URLSearchParams(window.location.search);
    const view = resolveFeedView(params.get("tab"), params.get("topic"), savedPreferences.defaultTab);
    setTab(view.tab);
    setTopic(view.topic);
    void reload(view.tab, view.topic);
  });

  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname === "/feed") restoreView();
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function selectTab(nextTab: FeedTabDto): void {
    if (nextTab === tab || loading) return;
    changeView(nextTab, topic);
  }

  function selectTopic(nextTopic: string): void {
    if (nextTopic === topic || loading) return;
    changeView(tab, nextTopic);
  }

  async function loadMore(): Promise<void> {
    if (nextCursor === null || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      await fetchFeed(tab, topic, nextCursor);
    } catch {
      setError("We could not load more posts. Try again in a moment.");
    } finally {
      setLoadingMore(false);
    }
  }

  async function toggleFollow(publicationSlug: string): Promise<void> {
    if (pendingFollow[publicationSlug] === true) return;
    const currentlyFollowing = followState[publicationSlug] === true;
    setPendingFollow((current) => ({ ...current, [publicationSlug]: true }));
    setFollowState((current) => ({ ...current, [publicationSlug]: !currentlyFollowing }));

    try {
      const response = await fetch(
        `/api/publications/${encodeURIComponent(publicationSlug)}/follow`,
        {
          method: currentlyFollowing ? "DELETE" : "POST",
          credentials: "same-origin",
          headers: { accept: "application/json" },
        },
      );
      if (!response.ok) {
        throw new Error("Follow failed");
      }
      const data = (await response.json()) as {
        following?: boolean;
        followerCount?: number;
      };
      if (typeof data.following === "boolean") {
        setFollowState((current) => ({
          ...current,
          [publicationSlug]: data.following === true,
        }));
      }
      if (!currentlyFollowing) {
        // A new follow can unlock followers-only posts already on screen.
        void reload(tab, topic);
      }
    } catch {
      setFollowState((current) => ({
        ...current,
        [publicationSlug]: currentlyFollowing,
      }));
      setError("We could not update that follow. Try again in a moment.");
    } finally {
      setPendingFollow((current) => {
        const next = { ...current };
        delete next[publicationSlug];
        return next;
      });
    }
  }

  function toggleDraftTopic(slug: string): void {
    setSavedNotice(false);
    setDraftTopics((current) =>
      current.includes(slug)
        ? current.filter((item) => item !== slug)
        : [...current, slug],
    );
  }

  async function savePreferences(): Promise<void> {
    if (savingPreferences) return;
    setSaveError(false);
    setSavingPreferences(true);
    setSavedNotice(false);
    try {
      const response = await fetch("/api/feed/preferences", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          topicSlugs: draftTopics,
          defaultTab: draftTab,
        }),
      });
      if (!response.ok) {
        throw new Error("Preferences failed");
      }
      const data = (await response.json()) as FeedPreferencesDto;
      setSavedPreferences(data);
      setDraftTopics(data.topicSlugs);
      setDraftTab(data.defaultTab);
      setSavedNotice(true);
      if (data.defaultTab !== tab) {
        changeView(data.defaultTab, topic);
      }
    } catch {
      setSaveError(true);
    } finally {
      setSavingPreferences(false);
    }
  }

  function moveTabFocus(event: ReactKeyboardEvent<HTMLDivElement>): void {
    const buttons = [...event.currentTarget.querySelectorAll("button")];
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

  const isEmpty = posts.length === 0 && !loading;
  const emptyFollowing = tab === "following" && isEmpty;
  const emptyGeneral = isEmpty && !emptyFollowing;

  return (
    <main id="main-content" className="feed-main reading-feed">
      <h1 className="sr-only">Feed</h1>
      <header className="feed-toolbar">
        <div className="feed-tabs" role="tablist" aria-label="Feed views" onKeyDown={moveTabFocus}>
          {FEED_TABS.map((item) => (
            <button
              key={item.key}
              id={`feed-tab-${item.key}`}
              type="button"
              role="tab"
              aria-controls="feed-stories"
              aria-selected={tab === item.key}
              tabIndex={tab === item.key ? 0 : -1}
              className="feed-tab"
              data-active={tab === item.key ? "true" : undefined}
              data-view={item.key}
              onClick={() => selectTab(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <button
          ref={tuneToggleRef}
          type="button"
          className="feed-tune-toggle"
          aria-expanded={tuneOpen}
          aria-controls={tuneOpen ? "feed-tune-panel" : undefined}
          title="Feed settings"
          onClick={() => (tuneOpen ? closeSettings() : openSettings())}
        >
          <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
            <path d="M3 6h4m4 0h6M3 14h8m4 0h2M7 3.5v5m8 3v5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <span className="sr-only">Feed settings{topic !== "" ? " (topic filter active)" : ""}</span>
          {topic !== "" ? <span className="feed-filter-active" aria-hidden="true" /> : null}
        </button>
      </header>

      <div id="feed-stories" role="tabpanel" aria-labelledby={`feed-tab-${tab}`}>
        {error !== null ? (
          <p className="feed-error" role="alert">
            {error}
          </p>
        ) : null}

        {loading ? (
          <p className={posts.length > 0 ? "sr-only" : "feed-status"} aria-live="polite">
            Loading…
          </p>
        ) : null}

        {emptyFollowing ? (
          <div className="feed-empty">
            <p className="feed-empty-title">Nothing here yet</p>
            <p className="feed-empty-copy">
              Follow a publication to see its posts, including followers-only work,
              in this tab.
            </p>
            <Link href="/topics" className={`feed-empty-link ${FOCUS_RING}`}>
              Browse topics
            </Link>
          </div>
        ) : null}

        {emptyGeneral ? (
          <div className="feed-empty">
            <p className="feed-empty-title">
              {tab === "for_you" ? "Your feed is quiet" : "No posts yet"}
            </p>
            <p className="feed-empty-copy">
              {tab === "for_you"
                ? "Follow a publication or pick a few topics in Feed settings to shape this view."
                : "Nothing has been published yet. Check back soon, or browse topics to find writers."}
            </p>
            <Link href="/topics" className={`feed-empty-link ${FOCUS_RING}`}>
              Browse topics
            </Link>
          </div>
        ) : null}

        <ul className="feed-list" aria-busy={loading}>
          {posts.map((post, index) => {
            const isOwnPublication =
              ownPublicationSlug !== null &&
              post.publication.slug === ownPublicationSlug;
            const following =
              followState[post.publication.slug] ?? post.publication.isFollowing;
            const followPending = pendingFollow[post.publication.slug] === true;
            return (
              <li key={post.id} className="feed-card" data-lead={index === 0 && !post.locked ? "true" : undefined}>
                <div className="feed-card-body">
                  <div className="feed-card-meta">
                    <Link
                      href={`/@${encodeURIComponent(post.publication.slug)}`}
                      className={`feed-publication ${FOCUS_RING}`}
                    >
                      {post.publication.name}
                    </Link>
                    <time className="feed-date" dateTime={post.publishedAt}>
                      {dateLabel(post.publishedAt)}
                    </time>

                    {isOwnPublication ? null : (
                      <button
                        type="button"
                        className="feed-follow"
                        data-following={following ? "true" : undefined}
                        aria-label={`Follow ${post.publication.name}`}
                        aria-pressed={following}
                        aria-busy={followPending ? true : undefined}
                        disabled={followPending}
                        onClick={() => void toggleFollow(post.publication.slug)}
                      >
                        {following ? "Following" : "Follow"}
                      </button>
                    )}
                  </div>

                  <h2 className="feed-card-title">
                    <Link
                      href={`/p/${encodeURIComponent(post.publication.slug)}/${encodeURIComponent(post.slug)}`}
                      className={`feed-card-link ${FOCUS_RING}`}
                    >
                      {post.title}
                    </Link>
                  </h2>

                  {post.excerpt ? <p className="feed-excerpt">{post.excerpt}</p> : null}

                  {post.locked ? (
                    <p className="feed-lock">
                      <span className="feed-lock-badge">Followers only</span>
                      <button
                        type="button"
                        className="feed-lock-action"
                        aria-busy={followPending ? true : undefined}
                        disabled={followPending}
                        onClick={() => void toggleFollow(post.publication.slug)}
                      >
                        Follow @{post.publication.slug} to read
                      </button>
                    </p>
                  ) : null}

                  {post.topics.length > 0 || post.commentCount > 0 || (index === 0 && !post.locked) ? (
                    <div className="feed-card-footer">
                      {post.topics.length > 0 ? (
                        <ul className="feed-topic-chips" aria-label="Topics">
                          {post.topics.map((item) => (
                              <li key={item.slug}>
                                <Link
                                  href={`/topics/${encodeURIComponent(item.slug)}`}
                                  className={`feed-topic-chip ${FOCUS_RING}`}
                                >
                                  {item.name}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        {post.commentCount > 0 ? (
                          <span className="feed-comments">
                            {post.commentCount} {post.commentCount === 1 ? "comment" : "comments"}
                          </span>
                        ) : null}
                        {index === 0 && !post.locked ? <ReadingPitch key={tab + ":" + topic} /> : null}
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>

        {nextCursor !== null ? (
          <div className="feed-more">
            <button
              type="button"
              className="feed-more-button"
              aria-busy={loadingMore ? true : undefined}
              onClick={() => void loadMore()}
              disabled={loadingMore}
            >
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          </div>
        ) : null}
      </div>

      {tuneOpen ? (
        <>
          <button
            type="button"
            className="feed-tune-scrim"
            aria-label="Close feed settings"
            onClick={closeSettings}
          />
          <aside
            ref={tunePanelRef}
            id="feed-tune-panel"
            className="feed-tune-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="feed-tune-title"
          >
            <div className="feed-tune-head">
              <h2 id="feed-tune-title" className="feed-tune-title">Tune your feed</h2>
              <button
                ref={tuneCloseRef}
                type="button"
                className="feed-tune-close"
                aria-label="Close feed settings"
                onClick={closeSettings}
              >
                ×
              </button>
            </div>

            <label className="workspace-appearance feed-current-topic">
              Show posts about
              <select value={topic} onChange={(event) => selectTopic(event.currentTarget.value)}>
                <option value="">All topics</option>
                {topics.map(({ slug, name }) => <option key={slug} value={slug}>{name}</option>)}
              </select>
            </label>

            <fieldset className="feed-tune-group">
              <legend className="feed-tune-legend">Topics you read</legend>
              <div className="feed-tune-topics">
                {topics.map((item) => (
                  <label key={item.slug} className="feed-tune-check">
                    <input
                      type="checkbox"
                      checked={selectedTopics.has(item.slug)}
                      onChange={() => toggleDraftTopic(item.slug)}
                    />
                    <span>{item.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="feed-tune-group">
              <legend className="feed-tune-legend">Default tab</legend>
              <div className="feed-tune-tabs">
                {FEED_TABS.map((item) => (
                  <label key={item.key} className="feed-tune-radio">
                    <input
                      type="radio"
                      name="feed-default-tab"
                      value={item.key}
                      checked={draftTab === item.key}
                      onChange={() => {
                        setSavedNotice(false);
                        setDraftTab(item.key);
                      }}
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="feed-tune-actions">
              <button
                type="button"
                className="feed-tune-save"
                onClick={() => void savePreferences()}
                disabled={savingPreferences}
              >
                {savingPreferences ? "Saving…" : "Save preferences"}
              </button>
              {savedNotice ? (
                <span className="feed-tune-saved" role="status">
                  Saved
                </span>
              ) : null}
            </div>

            {saveError && <p className="feed-error" role="alert">Your preferences could not be saved. Try saving again.</p>}

            <p className="feed-tune-summary">
              {savedPreferences.topicSlugs.length === 0
                ? "Following no topics yet."
                : `Following ${savedPreferences.topicSlugs.length} topic${
                    savedPreferences.topicSlugs.length === 1 ? "" : "s"
                  }.`}
            </p>
          </aside>
        </>
      ) : null}
    </main>
  );
}
