"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BODY_MAX_BYTES,
  TITLE_MAX,
  bodyValidationMessage,
  byteLength as utf8ByteLength,
  titleValidationMessage,
} from "@/modules/posts/input-rules";
import { normalizeHandleInput } from "@/modules/publications/slug-rules";
import {
  MAX_POST_TOPICS,
  toggleTopicSelection,
} from "@/modules/topics/topic-selection";
import { formatApiFailure, requestJson, type ApiFailure } from "./api";
import { SafeMarkdownPreview } from "./safe-preview";

export interface StudioTopicOption {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
}

export type PostAudienceVisibility = "public" | "followers_only";

export interface StudioEditorProps {
  readonly postId: string;
  readonly publicationSlug: string;
  readonly publicationName: string;
  readonly initialSlug: string;
  readonly initialStatus: "draft" | "published" | "deleted";
  readonly initialVisibility?: PostAudienceVisibility;
  readonly initialVersion: number;
  readonly initialTitle: string;
  readonly initialBodyMarkdown: string;
  readonly initialTopics: readonly StudioTopicOption[];
  readonly curatedTopics: readonly StudioTopicOption[];
}

type SaveIndicator =
  | "idle"
  | "dirty"
  | "saving"
  | "saved"
  | "conflict"
  | "failed";

/**
 * Counts whitespace-separated words in Markdown text without stripping code tokens unpredictably.
 */
export function countMarkdownWords(markdown: string): number {
  const trimmed = markdown.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Builds the plain-text Markdown backup copied to clipboard during conflict/auth recovery.
 */
export function formatConflictClipboardText(title: string, bodyMarkdown: string): string {
  const cleanTitle = title.trim();
  return cleanTitle ? `# ${cleanTitle}\n\n${bodyMarkdown}` : bodyMarkdown;
}

export function StudioEditor({
  postId,
  publicationSlug,
  publicationName,
  initialSlug,
  initialStatus,
  initialVisibility = "public",
  initialVersion,
  initialTitle,
  initialBodyMarkdown,
  initialTopics,
  curatedTopics: initialCuratedTopics,
}: StudioEditorProps) {
  const router = useRouter();

  const [title, setTitle] = useState(initialTitle);
  const [bodyMarkdown, setBodyMarkdown] = useState(initialBodyMarkdown);
  const [version, setVersion] = useState(initialVersion);
  const [status, setStatus] = useState<"draft" | "published" | "deleted">(
    initialStatus,
  );
  const [visibility, setVisibility] =
    useState<PostAudienceVisibility>(initialVisibility);
  const [currentSlug, setCurrentSlug] = useState(initialSlug);
  const [slugInput, setSlugInput] = useState(initialSlug);

  const [curatedTopics, setCuratedTopics] =
    useState<readonly StudioTopicOption[]>(initialCuratedTopics);
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>(() =>
    initialTopics.map((topic) => topic.slug),
  );
  const [topicLimitNotice, setTopicLimitNotice] = useState(false);

  const [editorMode, setEditorMode] = useState<"write" | "preview">("write");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [saveIndicator, setSaveIndicator] = useState<SaveIndicator>("idle");
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [bannerFailureStatus, setBannerFailureStatus] = useState<number | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);
  const [conflictSnapshot, setConflictSnapshot] = useState<{
    currentVersion: number;
    currentTitle: string;
    currentBodyMarkdown: string;
  } | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const saveInFlightRef = useRef(false);
  const [lastSaved, setLastSaved] = useState({
    title: initialTitle,
    bodyMarkdown: initialBodyMarkdown,
  });
  const saveShortcutRef = useRef<() => void>(() => {});
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const settingsCloseRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (initialCuratedTopics.length > 0) return;
    let active = true;
    void requestJson<{ topics: StudioTopicOption[] }>("/api/topics").then((res) => {
      if (active && res.ok && Array.isArray(res.data.topics)) {
        setCuratedTopics(res.data.topics);
      }
    });
    return () => {
      active = false;
    };
  }, [initialCuratedTopics.length]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  useEffect(() => {
    if (!settingsOpen) return undefined;
    settingsCloseRef.current?.focus();

    const drawer = drawerRef.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSettingsOpen(false);
        settingsTriggerRef.current?.focus();
        return;
      }
      if (event.key !== "Tab" || drawer === null) return;

      const focusable = [
        ...drawer.querySelectorAll<HTMLElement>(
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
        (document.activeElement === first || !drawer.contains(document.activeElement))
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
  }, [settingsOpen]);

  const bodyBytes = utf8ByteLength(bodyMarkdown);
  const wordCount = countMarkdownWords(bodyMarkdown);
  const isDirty =
    status !== "deleted" &&
    (title !== lastSaved.title || bodyMarkdown !== lastSaved.bodyMarkdown);
  const titleError = titleValidationMessage(title);
  const bodyError = bodyValidationMessage(bodyMarkdown);
  const validDraftInputs =
    status !== "deleted" && titleError === null && bodyError === null;

  function applyFailure(res: ApiFailure) {
    setBannerFailureStatus(res.status);
    if (res.status === 429) {
      setCooldownSeconds(res.retryAfterSeconds ?? 10);
    }
    if (
      res.status === 409 &&
      res.details &&
      typeof res.details.currentVersion === "number"
    ) {
      setSaveIndicator("conflict");
      setConflictSnapshot({
        currentVersion: res.details.currentVersion,
        currentTitle: res.details.currentTitle ?? title,
        currentBodyMarkdown: res.details.currentBodyMarkdown ?? bodyMarkdown,
      });
      setBannerMessage(
        `Draft conflict: server has version ${res.details.currentVersion}. Copy your local text or reload the latest saved draft.`,
      );
      return;
    }
    setBannerMessage(formatApiFailure(res));
  }

  async function saveDraftNow(
    mode: "manual" | "auto",
    nextVisibility: PostAudienceVisibility = visibility,
  ): Promise<number | null> {
    if (status === "deleted" || cooldownSeconds > 0) return null;
    if (saveInFlightRef.current) return null;
    if (!validDraftInputs) {
      if (mode === "manual") {
        setBannerFailureStatus(400);
        setBannerMessage(
          `Title must be 1-${TITLE_MAX} characters (single line) and body must be 1-${BODY_MAX_BYTES.toLocaleString()} UTF-8 bytes.`,
        );
      }
      return null;
    }

    saveInFlightRef.current = true;
    setSaveIndicator("saving");
    if (mode === "manual") {
      setBannerMessage(null);
      setBannerFailureStatus(null);
    }

    const res = await requestJson<{ version: number; updatedAt: string }>(
      `/api/posts/${encodeURIComponent(postId)}/draft`,
      {
        method: "PUT",
        body: JSON.stringify({
          expectedVersion: version,
          title,
          bodyMarkdown,
          visibility: nextVisibility,
        }),
      },
    );

    saveInFlightRef.current = false;

    if (!res.ok) {
      setSaveIndicator(res.status === 409 ? "conflict" : "failed");
      applyFailure(res);
      return null;
    }

    setLastSaved({ title, bodyMarkdown });
    setVersion(res.data.version);
    setConflictSnapshot(null);
    setBannerMessage(null);
    setBannerFailureStatus(null);
    setSaveIndicator("saved");
    return res.data.version;
  }

  useEffect(() => {
    saveShortcutRef.current = () => {
      void saveDraftNow("manual");
    };
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "s"
      ) {
        event.preventDefault();
        saveShortcutRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!isDirty) return undefined;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

  useEffect(() => {
    if (status === "deleted" || cooldownSeconds > 0 || conflictSnapshot !== null) {
      return undefined;
    }
    if (!isDirty || !validDraftInputs) return undefined;

    const timer = setTimeout(() => {
      void saveDraftNow("auto");
    }, 1_500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, bodyMarkdown, version, status, isDirty, validDraftInputs, cooldownSeconds, conflictSnapshot]);

  async function handleVisibilityChange(nextVisibility: PostAudienceVisibility) {
    if (status === "deleted" || cooldownSeconds > 0) return;
    setVisibility(nextVisibility);
    setStatusNotice(null);

    if (!validDraftInputs) {
      setStatusNotice(
        nextVisibility === "followers_only"
          ? "Audience set to Followers only — it will save with your draft."
          : "Audience set to Public — it will save with your draft.",
      );
      return;
    }

    const savedVersion = await saveDraftNow("manual", nextVisibility);
    if (savedVersion !== null) {
      setStatusNotice(
        nextVisibility === "followers_only"
          ? "Audience saved: Followers only."
          : "Audience saved: Public.",
      );
      router.refresh();
    }
  }

  async function handleCopyMyText() {
    const text = formatConflictClipboardText(title, bodyMarkdown);
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setStatusNotice("Copied your local draft text to the clipboard.");
        return;
      }
      setStatusNotice("Clipboard unavailable here — select and copy text directly from the editor.");
    } catch {
      setStatusNotice("Clipboard access was blocked — select and copy text directly from the editor.");
    }
  }

  function handleApplyConflictReload() {
    if (!conflictSnapshot) return;
    setVersion(conflictSnapshot.currentVersion);
    setTitle(conflictSnapshot.currentTitle);
    setBodyMarkdown(conflictSnapshot.currentBodyMarkdown);
    setLastSaved({
      title: conflictSnapshot.currentTitle,
      bodyMarkdown: conflictSnapshot.currentBodyMarkdown,
    });
    setConflictSnapshot(null);
    setBannerMessage(null);
    setBannerFailureStatus(null);
    setSaveIndicator("saved");
    setStatusNotice("Loaded the latest saved draft version.");
  }

  async function handleSaveTopics() {
    if (busyAction !== null || status === "deleted" || cooldownSeconds > 0) return;
    setBusyAction("topics");
    setBannerMessage(null);
    setBannerFailureStatus(null);
    setStatusNotice(null);

    const res = await requestJson<{ topics: StudioTopicOption[] }>(
      `/api/posts/${encodeURIComponent(postId)}/topics`,
      {
        method: "PUT",
        body: JSON.stringify({ topicSlugs: selectedSlugs }),
      },
    );

    setBusyAction(null);
    if (!res.ok) {
      applyFailure(res);
      return;
    }

    setSelectedSlugs(res.data.topics.map((topic) => topic.slug));
    setStatusNotice("Topics saved.");
    router.refresh();
  }

  async function handleRenameSlug() {
    if (busyAction !== null || cooldownSeconds > 0) return;
    const trimmed = slugInput.trim().toLowerCase();
    if (!trimmed) {
      setBannerFailureStatus(400);
      setBannerMessage("Enter a valid URL slug.");
      return;
    }

    setBusyAction("slug");
    setBannerMessage(null);
    setBannerFailureStatus(null);
    setStatusNotice(null);

    const res = await requestJson<{ id: string; slug: string; changed: boolean }>(
      `/api/posts/${encodeURIComponent(postId)}/slug`,
      {
        method: "POST",
        body: JSON.stringify({ slug: trimmed }),
      },
    );

    setBusyAction(null);
    if (!res.ok) {
      applyFailure(res);
      return;
    }

    setCurrentSlug(res.data.slug);
    setSlugInput(res.data.slug);
    setStatusNotice(
      res.data.changed
        ? "URL slug updated; previous links will redirect."
        : "Slug unchanged.",
    );
    router.refresh();
  }

  async function handleLifecycle(
    action: "publish" | "unpublish" | "delete" | "restore",
  ) {
    if (busyAction !== null || cooldownSeconds > 0) return;
    setBannerMessage(null);
    setBannerFailureStatus(null);
    setStatusNotice(null);

    let effectiveVersion = version;

    if (action === "publish" && (isDirty || version === 0)) {
      const savedVersion = await saveDraftNow("manual");
      if (savedVersion === null) return;
      effectiveVersion = savedVersion;
    }

    setBusyAction(action);
    const res = await requestJson<{
      id: string;
      status: "draft" | "published" | "deleted";
      version: number;
    }>(`/api/posts/${encodeURIComponent(postId)}/${action}`, {
      method: "POST",
      body: JSON.stringify({ expectedVersion: effectiveVersion }),
    });

    setBusyAction(null);
    setConfirmDelete(false);

    if (!res.ok) {
      applyFailure(res);
      return;
    }

    if (action === "delete") {
      setSettingsOpen(false);
      router.push("/dashboard?filter=deleted");
      router.refresh();
      return;
    }

    setStatus(res.data.status);
    setVersion(res.data.version);
    setStatusNotice(
      action === "publish"
        ? "Post published live."
        : action === "unpublish"
          ? "Post unpublished and returned to drafts."
          : "Post restored to drafts.",
    );
    router.refresh();
  }

  const livePostPath = `/p/${encodeURIComponent(publicationSlug)}/${encodeURIComponent(currentSlug)}`;
  const slugPreview = normalizeHandleInput(slugInput) || currentSlug;

  const saveLabel =
    saveIndicator === "saving"
      ? "Saving..."
      : saveIndicator === "saved"
        ? "Saved"
        : saveIndicator === "dirty"
          ? "Unsaved"
          : saveIndicator === "conflict"
            ? "Conflict"
            : saveIndicator === "failed"
              ? "Save failed"
              : version === 0
                ? "New draft"
                : "Saved";

  const showVersion = saveLabel === "Saved";

  const statusDotColor =
    saveIndicator === "conflict" || saveIndicator === "failed"
      ? "var(--status-amber)"
      : "var(--text-faint)";

  const actionsLocked = busyAction !== null || cooldownSeconds > 0;
  const signInHref = `/sign-in?next=${encodeURIComponent(`/studio/${postId}`)}`;

  return (
    <main id="main-content" className="studio-shell">
      <header className="studio-topbar">
        <div className="studio-topbar-left">
          <Link href="/dashboard" className="studio-back-link">
            Posts
          </Link>
          <span className="studio-topbar-status" aria-live="polite">
            <span
              aria-hidden="true"
              className="studio-status-dot"
              style={{ backgroundColor: statusDotColor }}
            />
            <span>{saveLabel}</span>
            {showVersion ? <span>v{version}</span> : null}
            <span className="hidden sm:inline" style={{ color: "var(--text-faint)" }}>
              {publicationName}
            </span>
          </span>
        </div>

        <div className="studio-topbar-right">
          <div className="studio-mode-switch" role="group" aria-label="Editor mode">
            <button
              type="button"
              aria-pressed={editorMode === "write"}
              onClick={() => setEditorMode("write")}
              className="studio-mode-btn"
              data-active={editorMode === "write" ? "true" : undefined}
            >
              Write
            </button>
            <button
              type="button"
              aria-pressed={editorMode === "preview"}
              onClick={() => setEditorMode("preview")}
              className="studio-mode-btn"
              data-active={editorMode === "preview" ? "true" : undefined}
            >
              Preview
            </button>
          </div>

          {status === "published" ? (
            <>
              <Link href={livePostPath} className="studio-quiet-btn hidden sm:inline-flex">
                View
              </Link>
              <button
                type="button"
                disabled={actionsLocked}
                onClick={() => void handleLifecycle("unpublish")}
                className="studio-quiet-btn hidden sm:inline-flex"
              >
                {busyAction === "unpublish" ? "Updating..." : "Unpublish"}
              </button>
              <button
                type="button"
                disabled={actionsLocked || !validDraftInputs}
                onClick={() => void handleLifecycle("publish")}
                className="studio-primary-btn"
              >
                {busyAction === "publish" ? "Updating..." : "Update"}
              </button>
            </>
          ) : status === "draft" ? (
            <button
              type="button"
              disabled={actionsLocked || !validDraftInputs}
              onClick={() => void handleLifecycle("publish")}
              className="studio-primary-btn"
            >
              {busyAction === "publish" ? "Publishing..." : "Publish post"}
            </button>
          ) : null}

          <button
            ref={settingsTriggerRef}
            type="button"
            className="studio-inspector-toggle"
            aria-expanded={settingsOpen}
            aria-controls="studio-settings-drawer"
            onClick={() => setSettingsOpen((open) => !open)}
          >
            Post settings
          </button>
        </div>
      </header>

      <div className="studio-sheet">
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
            Write actions paused for {cooldownSeconds}s to respect rate limits. Your text stays safe in the editor.
          </div>
        ) : null}

        {bannerMessage ? (
          <div
            role="alert"
            aria-live="polite"
            className="flex flex-col gap-3 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
            style={{
              backgroundColor: "var(--bg-surface2)",
              borderColor: "var(--status-amber)",
              color: "var(--text-primary)",
            }}
          >
            <span>{bannerMessage}</span>
            <div className="flex flex-wrap items-center gap-2">
              {conflictSnapshot || bannerFailureStatus === 401 ? (
                <button
                  type="button"
                  onClick={() => void handleCopyMyText()}
                  className="inline-flex min-h-[44px] cursor-pointer items-center rounded-md border px-3.5 py-2 text-xs font-medium"
                  style={{
                    borderColor: "var(--border-hairline)",
                    backgroundColor: "var(--bg-canvas)",
                    color: "var(--text-primary)",
                  }}
                >
                  Copy my text
                </button>
              ) : null}

              {conflictSnapshot ? (
                <button
                  type="button"
                  onClick={handleApplyConflictReload}
                  className="inline-flex min-h-[44px] cursor-pointer items-center rounded-md px-3.5 py-2 text-xs font-medium"
                  style={{
                    backgroundColor: "var(--btn-primary-bg)",
                    color: "var(--btn-primary-text)",
                  }}
                >
                  Reload latest draft
                </button>
              ) : null}

              {bannerFailureStatus === 401 ? (
                <Link
                  href={signInHref}
                  className="inline-flex min-h-[44px] items-center rounded-md px-3.5 py-2 text-xs font-medium"
                  style={{
                    backgroundColor: "var(--btn-primary-bg)",
                    color: "var(--btn-primary-text)",
                  }}
                >
                  Sign in again
                </Link>
              ) : null}

              {saveIndicator === "failed" &&
              (bannerFailureStatus === 0 || (bannerFailureStatus ?? 0) >= 500) &&
              cooldownSeconds === 0 ? (
                <button
                  type="button"
                  onClick={() => void saveDraftNow("manual")}
                  className="inline-flex min-h-[44px] cursor-pointer items-center rounded-md border px-3.5 py-2 text-xs font-medium"
                  style={{
                    borderColor: "var(--border-hairline)",
                    backgroundColor: "var(--bg-canvas)",
                    color: "var(--text-primary)",
                  }}
                >
                  Retry save
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {statusNotice ? (
          <p
            role="status"
            aria-live="polite"
            className="rounded-lg border px-4 py-3 text-sm"
            style={{
              backgroundColor: "var(--bg-surface1)",
              borderColor: "var(--status-live)",
              color: "var(--text-primary)",
            }}
          >
            {statusNotice}
          </p>
        ) : null}

        {status === "deleted" ? (
          <section
            aria-label="Deleted post notice"
            className="border p-6"
            style={{
              backgroundColor: "var(--bg-surface1)",
              borderColor: "var(--border-hairline)",
              borderRadius: "var(--radius-card)",
            }}
          >
            <h1 className="text-xl font-normal" style={{ fontFamily: "var(--font-display)" }}>
              This post is in trash
            </h1>
            <p className="mt-2 text-sm" style={{ color: "var(--text-muted)" }}>
              Restore this post to drafts before editing, changing audience visibility, or republishing.
            </p>
            <div className="mt-4">
              <button
                type="button"
                disabled={actionsLocked}
                onClick={() => void handleLifecycle("restore")}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-md px-5 py-2.5 text-sm font-medium"
                style={{
                  backgroundColor: "var(--btn-primary-bg)",
                  color: "var(--btn-primary-text)",
                }}
              >
                {busyAction === "restore" ? "Restoring..." : "Restore to drafts"}
              </button>
            </div>
          </section>
        ) : null}

        <section aria-label="Draft editor" className="studio-writing-sheet">
          <div>
            <label htmlFor="post-title" className="sr-only">
              Title
            </label>
            <input
              id="post-title"
              name="title"
              type="text"
              maxLength={TITLE_MAX}
              disabled={status === "deleted"}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setSaveIndicator("dirty");
              }}
              placeholder="Post title"
              className="studio-title-input"
            />
          </div>

          <div>
            <label htmlFor="post-body" className="sr-only">
              Story
            </label>

            {editorMode === "write" ? (
              <textarea
                id="post-body"
                name="bodyMarkdown"
                rows={18}
                disabled={status === "deleted"}
                value={bodyMarkdown}
                onChange={(e) => {
                  setBodyMarkdown(e.target.value);
                  setSaveIndicator("dirty");
                }}
                placeholder="Begin writing..."
                className="studio-story-textarea"
              />
            ) : (
              <div className="studio-preview-pane">
                <div className="editorial-reading">
                  <SafeMarkdownPreview content={bodyMarkdown} />
                </div>
              </div>
            )}
          </div>

          <div className="studio-sheet-footer">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-xs" style={{ color: "var(--text-faint)" }}>
                {wordCount.toLocaleString()} words
              </span>
              <span className="font-mono text-xs" style={{ color: "var(--text-faint)" }}>
                Ctrl+S to save
              </span>
              {bodyBytes > BODY_MAX_BYTES * 0.8 ? (
                <span className="text-xs" style={{ color: "var(--status-amber)" }} role="status">
                  Story is nearing the {BODY_MAX_BYTES.toLocaleString()}-byte limit.
                </span>
              ) : null}
            </div>

            <button
              type="button"
              disabled={status === "deleted" || saveIndicator === "saving" || cooldownSeconds > 0}
              onClick={() => void saveDraftNow("manual")}
              className="studio-quiet-btn"
            >
              {saveIndicator === "saving" ? "Saving..." : "Save draft"}
            </button>
          </div>
        </section>
      </div>

      {settingsOpen ? (
        <button
          type="button"
          className="studio-drawer-scrim"
          aria-label="Close post settings"
          onClick={() => {
            setSettingsOpen(false);
            settingsTriggerRef.current?.focus();
          }}
        />
      ) : null}

      <aside
        ref={drawerRef}
        id="studio-settings-drawer"
        className="studio-drawer"
        data-open={settingsOpen ? "true" : "false"}
        role="dialog"
        aria-modal="true"
        aria-labelledby="studio-settings-title"
        aria-hidden={!settingsOpen}
      >
        <div className="studio-drawer-head">
          <h2 id="studio-settings-title" className="studio-drawer-title">Post settings</h2>
          <button
            ref={settingsCloseRef}
            type="button"
            className="studio-quiet-btn"
            aria-label="Close post settings"
            onClick={() => {
              setSettingsOpen(false);
              settingsTriggerRef.current?.focus();
            }}
          >
            Close
          </button>
        </div>

        <div className="studio-drawer-body">
          <fieldset className="studio-drawer-section">
            <legend className="studio-drawer-label">Audience visibility</legend>
            <div className="studio-visibility-group" role="radiogroup" aria-label="Audience visibility">
              <label
                className="studio-visibility-option"
                data-active={visibility === "public" ? "true" : undefined}
              >
                <input
                  type="radio"
                  name="visibility"
                  value="public"
                  checked={visibility === "public"}
                  disabled={status === "deleted" || actionsLocked}
                  onChange={() => void handleVisibilityChange("public")}
                />
                <span>
                  <span className="studio-visibility-name">Public</span>
                  <span className="studio-visibility-desc">
                    Anyone on Inkwellio can read
                  </span>
                </span>
              </label>

              <label
                className="studio-visibility-option"
                data-active={visibility === "followers_only" ? "true" : undefined}
              >
                <input
                  type="radio"
                  name="visibility"
                  value="followers_only"
                  checked={visibility === "followers_only"}
                  disabled={status === "deleted" || actionsLocked}
                  onChange={() => void handleVisibilityChange("followers_only")}
                />
                <span>
                  <span className="studio-visibility-name">Followers only</span>
                  <span className="studio-visibility-desc">
                    Only you and people who follow your publication can read the full post
                  </span>
                </span>
              </label>
            </div>
            <p className="studio-drawer-hint">
              Drafts remain private to you until published.
            </p>
          </fieldset>

          <section className="studio-drawer-section" aria-labelledby="drawer-slug-heading">
            <label id="drawer-slug-heading" htmlFor="post-slug" className="studio-drawer-label">
              Post URL
            </label>
            <div className="flex flex-col gap-2">
              <input
                id="post-slug"
                name="slug"
                type="text"
                disabled={status === "deleted"}
                value={slugInput}
                onChange={(e) => setSlugInput(e.target.value)}
                aria-describedby="post-slug-preview"
                className="min-h-[44px] rounded-md border px-3 py-2 font-mono text-sm"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-hairline)",
                  color: "var(--text-primary)",
                }}
              />
              <button
                type="button"
                disabled={status === "deleted" || actionsLocked}
                onClick={() => void handleRenameSlug()}
                className="studio-quiet-btn self-start"
              >
                {busyAction === "slug" ? "Updating..." : "Update slug"}
              </button>
            </div>
            <p id="post-slug-preview" className="studio-drawer-hint font-mono">
              /p/{publicationSlug}/{slugPreview}
            </p>
          </section>

          <section className="studio-drawer-section" aria-labelledby="drawer-topics-heading">
            <div className="flex items-baseline justify-between gap-2">
              <h3 id="drawer-topics-heading" className="studio-drawer-label">
                Football topics
              </h3>
              <span className="font-mono text-xs" style={{ color: "var(--text-faint)" }}>
                {selectedSlugs.length}/{MAX_POST_TOPICS} selected
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {curatedTopics.map((topic) => {
                const active = selectedSlugs.includes(topic.slug);
                return (
                  <button
                    key={topic.slug}
                    type="button"
                    disabled={status === "deleted"}
                    aria-pressed={active}
                    onClick={() => {
                      const result = toggleTopicSelection(selectedSlugs, topic.slug);
                      setSelectedSlugs(result.next);
                      setTopicLimitNotice(result.atLimit);
                    }}
                    className="inline-flex min-h-[44px] cursor-pointer items-center rounded-full border px-3.5 py-1.5 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                    style={{
                      backgroundColor: active
                        ? "var(--btn-primary-bg)"
                        : "var(--bg-canvas)",
                      color: active
                        ? "var(--btn-primary-text)"
                        : "var(--text-primary)",
                      borderColor: "var(--border-hairline)",
                    }}
                  >
                    {topic.name}
                  </button>
                );
              })}
            </div>

            {topicLimitNotice ? (
              <p className="studio-drawer-hint">
                Maximum {MAX_POST_TOPICS} topics allowed per post. Deselect one first.
              </p>
            ) : null}

            <button
              type="button"
              disabled={status === "deleted" || actionsLocked}
              onClick={() => void handleSaveTopics()}
              className="studio-quiet-btn self-start"
            >
              {busyAction === "topics" ? "Saving topics..." : "Save topics"}
            </button>
          </section>

          {status !== "deleted" ? (
            <section className="studio-drawer-section studio-drawer-danger" aria-labelledby="drawer-danger-heading">
              <h3 id="drawer-danger-heading" className="studio-drawer-label">
                Danger zone
              </h3>
              {status === "published" ? (
                <button
                  type="button"
                  disabled={actionsLocked}
                  onClick={() => void handleLifecycle("unpublish")}
                  className="studio-quiet-btn self-start sm:hidden"
                >
                  {busyAction === "unpublish" ? "Updating..." : "Unpublish"}
                </button>
              ) : null}
              {confirmDelete ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={actionsLocked}
                    onClick={() => void handleLifecycle("delete")}
                    className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-md px-4 py-2 text-sm font-medium"
                    style={{
                      backgroundColor: "var(--btn-primary-bg)",
                      color: "var(--btn-primary-text)",
                    }}
                  >
                    {busyAction === "delete" ? "Deleting..." : "Confirm delete"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="studio-quiet-btn"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={actionsLocked}
                  onClick={() => setConfirmDelete(true)}
                  className="studio-quiet-btn self-start"
                >
                  Move to trash
                </button>
              )}
            </section>
          ) : null}
        </div>
      </aside>
    </main>
  );
}
