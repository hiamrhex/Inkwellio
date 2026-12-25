"use client";

import { useEffect, useMemo, useRef, useState, type FocusEvent } from "react";
import Link from "next/link";
import {
  FEED_TABS,
  type FeedPostDto,
  type FeedPreferencesDto,
  type FeedTabDto,
  type FeedTopicDto,
} from "./feed-types";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]";

function keepTopicPillVisible(event: FocusEvent<HTMLDivElement>) {
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.classList.contains("feed-topic-pill")) {
    return;
  }
  // Chromium leaves a partially visible pill clipped at the horizontal
  // scrollport edge when focus moves by keyboard. Reveal the whole pill so
  // its 2px outline and 2px offset stay inside .feed-topics.
  target.scrollIntoView({ block: "nearest", inline: "nearest" });
}

interface FeedViewProps {
  readonly initialPosts: readonly FeedPostDto[];
  readonly initialNextCursor: string | null;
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
  return value.slice(0, 10);
}

export function FeedView({
  initialPosts,
  initialNextCursor,
  initialTab,
  preferences,
  topics,
  ownPublicationSlug,
}: FeedViewProps) {
  const [tab, setTab] = useState<FeedTabDto>(initialTab);
  const [topic, setTopic] = useState("");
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
  const [savedNotice, setSavedNotice] = useState(false);
  const tuneToggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!tuneOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setTuneOpen(false);
        tuneToggleRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tuneOpen]);

  const selectedTopics = useMemo(
    () => new Set(draftTopics),
    [draftTopics],
  );

  async function fetchFeed(
    nextTab: FeedTabDto,
    nextTopic: string,
    cursor?: string,
  ): Promise<void> {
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
    setLoading(true);
    setError(null);
    try {
      await fetchFeed(nextTab, nextTopic);
    } catch {
      setError("We could not load that view. Try again in a moment.");
    } finally {
      setLoading(false);
    }
  }

  function selectTab(nextTab: FeedTabDto): void {
    if (nextTab === tab || loading) return;
    setTab(nextTab);
    void reload(nextTab, topic);
  }

  function selectTopic(nextTopic: string): void {
    if (nextTopic === topic || loading) return;
    setTopic(nextTopic);
    void reload(tab, nextTopic);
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
        setTab(data.defaultTab);
        void reload(data.defaultTab, topic);
      }
    } catch {
      setError("We could not save your feed preferences. Try again in a moment.");
    } finally {
      setSavingPreferences(false);
    }
  }

  const isEmpty = posts.length === 0 && !loading;
  const emptyFollowing = tab === "following" && isEmpty;
  const emptyGeneral = isEmpty && !emptyFollowing;

  return (
    <main id="main-content" className="feed-main">
      <header className="feed-header">
        <div>
          <h1 className="feed-title">Home</h1>
          <p className="feed-intro">Football analysis, history and culture from independent writers.</p>
        </div>
        <div className="feed-header-actions">
          <Link href="/search" className="feed-tune-toggle feed-search-link">Search posts</Link>
          <button
            ref={tuneToggleRef}
            type="button"
            className="feed-tune-toggle"
            aria-expanded={tuneOpen}
            aria-controls="feed-tune-panel"
            onClick={() => setTuneOpen((open) => !open)}
          >
            Tune feed
          </button>
        </div>
      </header>

      <div className="feed-tabs" role="tablist" aria-label="Feed views">
        {FEED_TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className="feed-tab"
            data-active={tab === item.key ? "true" : undefined}
            onClick={() => selectTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="feed-topics" aria-label="Filter by topic" onFocus={keepTopicPillVisible}>
        <button
          type="button"
          className="feed-topic-pill"
          data-active={topic === "" ? "true" : undefined}
          aria-pressed={topic === ""}
          onClick={() => selectTopic("")}
        >
          All topics
        </button>
        {topics.map((item) => (
          <button
            key={item.slug}
            type="button"
            className="feed-topic-pill"
            data-active={topic === item.slug ? "true" : undefined}
            aria-pressed={topic === item.slug}
            onClick={() => selectTopic(item.slug)}
          >
            {item.name}
          </button>
        ))}
      </div>

      {error !== null ? (
        <p className="feed-error" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="feed-status" aria-live="polite">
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
              ? "Follow a publication or pick a few topics in Tune feed to shape this view."
              : "Nothing has been published yet. Check back soon, or browse topics to find writers."}
          </p>
          <Link href="/topics" className={`feed-empty-link ${FOCUS_RING}`}>
            Browse topics
          </Link>
        </div>
      ) : null}

      <ul className="feed-list">
        {posts.map((post) => {
          const isOwnPublication =
            ownPublicationSlug !== null &&
            post.publication.slug === ownPublicationSlug;
          const following =
            followState[post.publication.slug] === true ||
            post.publication.isFollowing;
          const followPending = pendingFollow[post.publication.slug] === true;
          return (
            <li key={post.id} className="feed-card">
              <div className="feed-card-row">
                <div className="feed-card-marker">
                  <time className="feed-date" dateTime={post.publishedAt}>
                    {dateLabel(post.publishedAt)}
                  </time>
                </div>

                <div className="feed-card-body">
                  <div className="feed-card-meta">
                    <Link
                      href={`/@${encodeURIComponent(post.publication.slug)}`}
                      className={`feed-publication ${FOCUS_RING}`}
                    >
                      {post.publication.name}
                    </Link>
                    <span className="feed-handle">@{post.publication.slug}</span>

                    {isOwnPublication ? null : (
                      <button
                        type="button"
                        className="feed-follow"
                        data-following={following ? "true" : undefined}
                        aria-pressed={following}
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

                  <p className="feed-excerpt">{post.excerpt}</p>

                  {post.locked ? (
                    <p className="feed-lock">
                      <span className="feed-lock-badge">Followers only</span>
                      <button
                        type="button"
                        className="feed-lock-action"
                        disabled={followPending}
                        onClick={() => void toggleFollow(post.publication.slug)}
                      >
                        Follow @{post.publication.slug} to read
                      </button>
                    </p>
                  ) : null}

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
                    ) : (
                      <span />
                    )}
                    <span className="feed-comments">
                      {post.commentCount} {post.commentCount === 1 ? "comment" : "comments"}
                    </span>
                  </div>
                </div>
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
            onClick={() => void loadMore()}
            disabled={loadingMore}
          >
            {loadingMore ? "Loading…" : "Load more"}
          </button>
        </div>
      ) : null}

      {tuneOpen ? (
        <>
          <button
            type="button"
            className="feed-tune-scrim"
            aria-label="Close feed settings"
            onClick={() => setTuneOpen(false)}
          />
          <aside
            id="feed-tune-panel"
            className="feed-tune-panel"
            aria-label="Tune your feed"
          >
            <div className="feed-tune-head">
              <h2 className="feed-tune-title">Tune your feed</h2>
              <button
                type="button"
                className="feed-tune-close"
                aria-label="Close feed settings"
                onClick={() => setTuneOpen(false)}
              >
                ×
              </button>
            </div>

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
