"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  formatApiFailure,
  requestAccountExportDownload,
  requestJson,
  type ApiFailure,
} from "./api";
import {
  FEED_TABS,
  type FeedTabDto,
} from "@/components/feed/feed-types";
import { WorkspaceAppearance } from "@/components/workspace-shell";
import type { StudioSession } from "./server-data";

export interface SettingsPublicationSummary {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
}

export interface SettingsPrivacyClientProps {
  readonly session: StudioSession;
  readonly publication: SettingsPublicationSummary | null;
  readonly postCounts: {
    readonly draft: number;
    readonly published: number;
    readonly deleted: number;
  };
  readonly preferences: {
    readonly topicSlugs: readonly string[];
    readonly defaultTab: FeedTabDto;
  };
  readonly topics: readonly {
    readonly slug: string;
    readonly name: string;
  }[];
  readonly publicationVisibility: "public" | "followers_only" | null;
}

interface NoticeState {
  readonly kind: "error" | "success";
  readonly message: string;
}

const SETTINGS_GROUPS = [
  {
    label: "Preferences",
    items: [
      { id: "reading-feed", label: "Reading feed", keywords: "topics personalization default tab latest following" },
      { id: "appearance", label: "Appearance", keywords: "theme dark light system display" },
    ],
  },
  {
    label: "Account",
    items: [
      { id: "account-overview", label: "Account & publication", keywords: "email profile name handle drafts" },
      { id: "publication-audience", label: "Publication audience", keywords: "visibility followers public posts" },
    ],
  },
  {
    label: "Privacy",
    items: [
      { id: "data-export", label: "Export your data", keywords: "download archive json copy" },
      { id: "delete-account", label: "Delete account", keywords: "erase remove password confirmation" },
    ],
  },
] as const;

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function SettingsIndex({ hasPublication }: { readonly hasPublication: boolean }) {
  const search = useRef<HTMLInputElement>(null);
  const hash = useSyncExternalStore(subscribeToHash, () => window.location.hash, () => "");
  const activeId = hash && hash !== "#settings-index" ? hash.slice(1) : "account-overview";
  const [query, setQuery] = useState("");
  const terms = query.toLowerCase().trim().split(/\s+/);
  const groups = SETTINGS_GROUPS.map((group) => ({
    label: group.label,
    items: group.items.filter((item) =>
      (hasPublication || item.id !== "publication-audience") &&
      terms.every((term) => `${item.label} ${item.keywords}`.toLowerCase().includes(term)),
    ),
  })).filter(({ items }) => items.length > 0);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.key !== "/" || event.altKey || event.ctrlKey || event.metaKey ||
          !(event.target instanceof HTMLElement) ||
          event.target.closest("input, textarea, select, [contenteditable]") ||
          !search.current?.getClientRects().length) return;
      event.preventDefault();
      search.current.focus();
    }

    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  return (
    <aside className="settings-index" id="settings-index" tabIndex={-1}>
      <label className="settings-search">
        <span className="sr-only">Search settings</span>
        <input ref={search} type="search" value={query} placeholder="Search settings"
          onChange={(event) => setQuery(event.currentTarget.value)} />
        <kbd aria-hidden="true">/</kbd>
      </label>
      <nav aria-label="Settings sections">
        {groups.map(({ label, items }) => (
          <div className="settings-group" key={label}>
            <h2>{label}</h2>
            <ul>
              {items.map((item) => (
                <li key={item.id}>
                  <a href={`#${item.id}`} aria-current={activeId === item.id ? "location" : undefined}>
                    {item.label}<span aria-hidden="true">›</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      {groups.length === 0 ? <p className="settings-no-results" role="status">No settings match “{query}”.</p> : null}
    </aside>
  );
}

export function SettingsPrivacyClient({
  session,
  publication,
  postCounts,
  preferences,
  topics,
  publicationVisibility,
}: SettingsPrivacyClientProps) {
  const router = useRouter();
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);
  const [notice, setNotice] = useState<NoticeState | null>(null);

  const [topicSlugs, setTopicSlugs] = useState<readonly string[]>(
    preferences.topicSlugs,
  );
  const [defaultTab, setDefaultTab] = useState<FeedTabDto>(preferences.defaultTab);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [preferencesSaved, setPreferencesSaved] = useState(false);

  const [audience, setAudience] = useState<"public" | "followers_only">(
    publicationVisibility ?? "public",
  );
  const [savingAudience, setSavingAudience] = useState(false);
  const [audienceSaved, setAudienceSaved] = useState(false);

  const [erasureStep, setErasureStep] = useState<"request" | "confirm" | "erased">("request");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [confirmPhrase, setConfirmPhrase] = useState("");
  const [erasureExpiresInSeconds, setErasureExpiresInSeconds] = useState<number | null>(null);

  useEffect(() => {
    if (cooldownSeconds <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  function reportFailure(res: ApiFailure) {
    if (res.status === 429) {
      setCooldownSeconds(res.retryAfterSeconds ?? 15);
    }
    setNotice({ kind: "error", message: formatApiFailure(res) });
  }

  async function handleExportData() {
    if (busyAction !== null || cooldownSeconds > 0) return;
    setBusyAction("export");
    setNotice(null);

    const res = await requestAccountExportDownload();
    setBusyAction(null);

    if (!res.ok) {
      reportFailure(res);
      return;
    }

    try {
      const blob = new Blob([res.jsonText], { type: "application/json;charset=utf-8" });
      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = blobUrl;
      anchor.download = res.filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);

      setNotice({
        kind: "success",
        message: `Downloaded ${res.filename}. Exports are rate limited to once per hour.`,
      });
    } catch {
      setNotice({
        kind: "error",
        message: "Export finished, but the browser could not save the file automatically.",
      });
    }
  }

  async function handleRequestErasure(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyAction !== null || cooldownSeconds > 0) return;
    setBusyAction("erasure-request");
    setNotice(null);

    const res = await requestJson<{ requested: boolean; expiresInSeconds: number }>(
      "/api/account/erasure/request",
      {
        method: "POST",
        body: JSON.stringify({ password }),
      },
    );

    setBusyAction(null);
    if (!res.ok) {
      reportFailure(res);
      return;
    }

    setPassword("");
    setErasureExpiresInSeconds(res.data.expiresInSeconds);
    setErasureStep("confirm");
    setNotice({
      kind: "success",
      message: `Sent deletion confirmation code to ${session.email}. Enter it below within ${Math.max(1, Math.round(res.data.expiresInSeconds / 60))} minutes.`,
    });
  }

  async function handleConfirmErasure(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyAction !== null || cooldownSeconds > 0) return;

    const cleanToken = token.trim();
    if (!cleanToken) {
      setNotice({ kind: "error", message: "Enter the confirmation token from your email." });
      return;
    }
    if (confirmPhrase.trim() !== "DELETE") {
      setNotice({ kind: "error", message: 'Type DELETE in the confirmation box to continue.' });
      return;
    }

    setBusyAction("erasure-confirm");
    setNotice(null);

    const res = await requestJson<{ erased: boolean }>(
      "/api/account/erasure/confirm",
      {
        method: "POST",
        body: JSON.stringify({ token: cleanToken }),
      },
    );

    setBusyAction(null);
    if (!res.ok) {
      if (res.status === 410) {
        setErasureStep("request");
        setToken("");
        setConfirmPhrase("");
      }
      reportFailure(res);
      return;
    }

    try {
      await fetch("/api/auth/sign-out", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
    } catch {
      // Account and sessions were already deleted on the server.
    }

    setErasureStep("erased");
    setNotice({
      kind: "success",
      message: "Your account and all associated content have been permanently deleted.",
    });
    router.refresh();
  }

  async function handleSavePreferences(): Promise<void> {
    if (savingPreferences || cooldownSeconds > 0) return;
    setSavingPreferences(true);
    setPreferencesSaved(false);
    setNotice(null);

    const res = await requestJson<{
      topicSlugs: string[];
      defaultTab: FeedTabDto;
    }>("/api/feed/preferences", {
      method: "PATCH",
      body: JSON.stringify({ topicSlugs, defaultTab }),
    });

    setSavingPreferences(false);
    if (!res.ok) {
      reportFailure(res);
      return;
    }
    setTopicSlugs(res.data.topicSlugs);
    setDefaultTab(res.data.defaultTab);
    setPreferencesSaved(true);
  }

  async function handleSaveAudience(): Promise<void> {
    if (savingAudience || cooldownSeconds > 0) return;
    setSavingAudience(true);
    setAudienceSaved(false);
    setNotice(null);

    const res = await requestJson<{
      defaultVisibility: "public" | "followers_only";
    }>("/api/publications/me", {
      method: "PATCH",
      body: JSON.stringify({ defaultVisibility: audience }),
    });

    setSavingAudience(false);
    if (!res.ok) {
      reportFailure(res);
      return;
    }
    setAudience(res.data.defaultVisibility);
    setAudienceSaved(true);
  }

  const actionsLocked = busyAction !== null || cooldownSeconds > 0;

  if (erasureStep === "erased") {
    return (
      <main
        id="main-content"
        className="workspace-main"
        style={{
          backgroundColor: "var(--bg-canvas)",
          color: "var(--text-primary)",
        }}
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          <section
            aria-labelledby="account-erased-heading"
            className="border p-6 sm:p-8"
            style={{
              backgroundColor: "var(--bg-surface1)",
              borderColor: "var(--status-live)",
              borderRadius: "var(--radius-card)",
              boxShadow: "var(--shadow-card)",
            }}
          >
            <h1
              id="account-erased-heading"
              className="text-2xl font-normal sm:text-3xl"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Account deleted
            </h1>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--text-muted)" }}>
              Your writer account, active sessions, publication, drafts, and published posts have been removed from the live database.
            </p>
            <div className="mt-6">
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center justify-center rounded-md px-5 py-2.5 text-sm font-medium"
                style={{
                  backgroundColor: "var(--btn-primary-bg)",
                  color: "var(--btn-primary-text)",
                }}
              >
                Return home
              </Link>
            </div>
          </section>
        </div>
      </main>
    );
  }

  return (
    <main id="main-content" className="workspace-main settings-workspace">
      <header className="settings-masthead">
        <h1>Settings</h1>
      </header>
      <div className="settings-layout">
        <SettingsIndex hasPublication={publication !== null} />
        <div className="settings-detail">
          <a className="settings-back" href="#settings-index">← All settings</a>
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
            Rate limit active: retry in {cooldownSeconds}s.
          </div>
        ) : null}

        {notice ? (
          <div
            role={notice.kind === "error" ? "alert" : "status"}
            aria-live="polite"
            className="rounded-lg border px-4 py-3 text-sm"
            style={{
              backgroundColor: "var(--bg-surface2)",
              borderColor:
                notice.kind === "success"
                  ? "var(--status-live)"
                  : "var(--status-amber)",
              color: "var(--text-primary)",
            }}
          >
            {notice.message}
          </div>
        ) : null}

        <section id="reading-feed" tabIndex={-1} aria-labelledby="reading-feed-heading" className="settings-panel">
          <div>
            <h2 id="reading-feed-heading" className="text-base font-semibold">
              Reading feed
            </h2>
            <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
              Choose the topics and the tab your feed opens on. You can change
              this any time from the feed itself.
            </p>
          </div>

          <fieldset className="border-0 p-0">
            <legend className="text-sm font-medium">Topics</legend>
            <div className="settings-options">
              {topics.length === 0 ? (
                <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                  No topics are available yet.
                </p>
              ) : (
                topics.map((topic) => {
                  const checked = topicSlugs.includes(topic.slug);
                  return (
                    <label
                      key={topic.slug}
                      className="settings-option"
                      style={{
                        borderColor: checked
                          ? "var(--status-live)"
                          : "var(--border-hairline)",
                        color: "var(--text-primary)",
                      }}
                    >
                      <input
                        type="checkbox"
                        className="settings-choice-input"
                        checked={checked}
                        onChange={() => {
                          setPreferencesSaved(false);
                          setTopicSlugs((current) =>
                            current.includes(topic.slug)
                              ? current.filter((slug) => slug !== topic.slug)
                              : [...current, topic.slug],
                          );
                        }}
                        style={{ accentColor: "var(--status-live)" }}
                      />
                      <span>{topic.name}</span>
                    </label>
                  );
                })
              )}
            </div>
          </fieldset>

          <fieldset className="border-0 p-0">
            <legend className="text-sm font-medium">Default tab</legend>
            <div className="settings-options">
              {FEED_TABS.map((tab) => (
                <label
                  key={tab.key}
                  className="settings-option"
                  style={{
                    borderColor:
                      defaultTab === tab.key
                        ? "var(--status-live)"
                        : "var(--border-hairline)",
                    color: "var(--text-primary)",
                  }}
                >
                  <input
                    type="radio"
                    name="default-tab"
                    className="settings-choice-input"
                    value={tab.key}
                    checked={defaultTab === tab.key}
                    onChange={() => {
                      setPreferencesSaved(false);
                      setDefaultTab(tab.key);
                    }}
                    style={{ accentColor: "var(--status-live)" }}
                  />
                  <span>{tab.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleSavePreferences()}
              disabled={savingPreferences || actionsLocked}
              className="inline-flex min-h-[44px] items-center justify-center rounded-md px-5 py-2.5 text-sm font-medium"
              style={{
                backgroundColor: "var(--btn-primary-bg)",
                color: "var(--btn-primary-text)",
                opacity: savingPreferences || actionsLocked ? 0.6 : 1,
              }}
            >
              {savingPreferences ? "Saving…" : "Save feed settings"}
            </button>
            {preferencesSaved ? (
              <span
                role="status"
                className="text-xs"
                style={{ color: "var(--status-live)" }}
              >
                Saved
              </span>
            ) : null}
          </div>
        </section>

        <section id="appearance" tabIndex={-1} aria-labelledby="appearance-heading" className="settings-panel">
          <div>
            <h2 id="appearance-heading">Appearance</h2>
            <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
              Set a theme for Inkwellio on this device.
            </p>
          </div>
          <WorkspaceAppearance label="Theme" />
        </section>

        {publication ? (
          <section id="publication-audience" tabIndex={-1} aria-labelledby="publication-audience-heading" className="settings-panel">
            <div>
              <h2 id="publication-audience-heading" className="text-base font-semibold">
                Publication audience
              </h2>
              <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
                The default for new posts on {publication.name}. Existing posts
                keep their own setting.
              </p>
            </div>

            <fieldset className="flex flex-col gap-3 border-0 p-0">
              <legend className="sr-only">Default publication audience</legend>
              <label className="flex min-h-[44px] items-start gap-3 text-sm">
                <input
                  type="radio"
                  name="publication-audience"
                  className="settings-choice-input settings-choice-input--row"
                  value="public"
                  checked={audience === "public"}
                  onChange={() => {
                    setAudienceSaved(false);
                    setAudience("public");
                  }}
                  style={{ accentColor: "var(--status-live)" }}
                />
                <span>
                  <span className="font-medium">Public</span>
                  <span className="block" style={{ color: "var(--text-muted)" }}>
                    Anyone can read every new post, signed in or not.
                  </span>
                </span>
              </label>
              <label className="flex min-h-[44px] items-start gap-3 text-sm">
                <input
                  type="radio"
                  name="publication-audience"
                  className="settings-choice-input settings-choice-input--row"
                  value="followers_only"
                  checked={audience === "followers_only"}
                  onChange={() => {
                    setAudienceSaved(false);
                    setAudience("followers_only");
                  }}
                  style={{ accentColor: "var(--status-live)" }}
                />
                <span>
                  <span className="font-medium">Followers only</span>
                  <span className="block" style={{ color: "var(--text-muted)" }}>
                    New posts show a short preview until someone follows you.
                  </span>
                </span>
              </label>
            </fieldset>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void handleSaveAudience()}
                disabled={savingAudience || actionsLocked}
                className="inline-flex min-h-[44px] items-center justify-center rounded-md px-5 py-2.5 text-sm font-medium"
                style={{
                  backgroundColor: "var(--btn-primary-bg)",
                  color: "var(--btn-primary-text)",
                  opacity: savingAudience || actionsLocked ? 0.6 : 1,
                }}
              >
                {savingAudience ? "Saving…" : "Save audience"}
              </button>
              {audienceSaved ? (
                <span
                  role="status"
                  className="text-xs"
                  style={{ color: "var(--status-live)" }}
                >
                  Saved
                </span>
              ) : null}
            </div>
          </section>
        ) : null}

        <section id="account-overview" tabIndex={-1} aria-labelledby="account-overview-heading" className="settings-panel">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div>
              <h2 id="account-overview-heading" className="text-base font-semibold">
                Account &amp; publication
              </h2>
              <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
                Signed in as{" "}
                <span className="font-mono" style={{ color: "var(--text-primary)" }}>
                  {session.email}
                </span>
                {session.name ? ` (${session.name})` : ""}
              </p>
            </div>
          </div>

          <div
            className="rounded-lg border p-4 text-sm"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: "var(--border-hairline)",
            }}
          >
            {publication ? (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-lg font-medium">{publication.name}</p>
                    <p className="text-xs" style={{ color: "var(--text-faint)" }}>
                      /@{publication.slug}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href="/dashboard"
                      className="inline-flex min-h-[44px] items-center rounded-md border px-3.5 py-2 text-xs font-medium hover:opacity-85"
                      style={{
                        borderColor: "var(--border-hairline)",
                        color: "var(--text-primary)",
                      }}
                    >
                      Open dashboard
                    </Link>
                    <Link
                      href={`/@${encodeURIComponent(publication.slug)}`}
                      className="inline-flex min-h-[44px] items-center rounded-md border px-3.5 py-2 text-xs font-medium hover:opacity-85"
                      style={{
                        borderColor: "var(--border-hairline)",
                        color: "var(--text-muted)",
                      }}
                    >
                      Public page
                    </Link>
                  </div>
                </div>
                <p
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"
                  style={{ color: "var(--text-muted)" }}
                >
                  <span>{postCounts.published} published</span>
                  <span>{postCounts.draft} drafts</span>
                  <span>{postCounts.deleted} in trash</span>
                </p>
                <p className="text-xs" style={{ color: "var(--text-faint)" }}>
                  Publication names and handles are permanent once created.
                </p>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span style={{ color: "var(--text-muted)" }}>
                  No publication created yet for this account.
                </span>
                <Link
                  href="/dashboard"
                  className="inline-flex min-h-[44px] items-center rounded-md border px-3.5 py-2 text-xs font-medium"
                  style={{
                    borderColor: "var(--border-hairline)",
                    color: "var(--text-primary)",
                  }}
                >
                  Create publication
                </Link>
              </div>
            )}
          </div>
        </section>

        <section id="data-export" tabIndex={-1} aria-labelledby="data-export-heading" className="settings-panel">
          <div>
            <h2 id="data-export-heading" className="text-base font-semibold">
              Export your data
            </h2>
            <p className="mt-1 text-sm leading-relaxed" style={{ color: "var(--text-muted)" }}>
              Download a machine-readable JSON copy of your profile, publication, slug history, drafts, revisions, and security audit log. Direct browser downloads are capped at 25 MB and limited to one export per hour.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={actionsLocked}
              onClick={() => void handleExportData()}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-md border px-5 py-2.5 text-sm font-medium transition-opacity hover:opacity-85 disabled:opacity-60"
              style={{
                borderColor: "var(--border-hairline)",
                backgroundColor: "var(--bg-surface2)",
                color: "var(--text-primary)",
              }}
            >
              {busyAction === "export" ? "Preparing JSON..." : "Export JSON"}
            </button>
            <Link
              href="/privacy"
              className="inline-flex min-h-[44px] items-center text-sm underline underline-offset-4 hover:opacity-80"
              style={{ color: "var(--text-muted)" }}
            >
              Read Privacy Policy
            </Link>
          </div>
        </section>

        <section id="delete-account" tabIndex={-1} aria-labelledby="delete-account-heading" className="settings-panel">
          <div>
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-block h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: "var(--status-amber)" }}
              />
              <h2 id="delete-account-heading" className="text-base font-semibold">
                Delete account
              </h2>
            </div>
            <p className="mt-1 text-sm leading-relaxed" style={{ color: "var(--text-muted)" }}>
              Account deletion is permanent and removes your profile, sessions, publication, drafts, published posts, and revisions. For verification, a single-use 15-minute confirmation code is emailed to{" "}
              <span className="font-mono" style={{ color: "var(--text-primary)" }}>
                {session.email}
              </span>
              .
            </p>
          </div>

          {erasureStep === "request" ? (
            <form onSubmit={handleRequestErasure} className="flex max-w-md flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="erasure-password" className="text-sm font-medium">
                  Current password
                </label>
                <input
                  id="erasure-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="min-h-[44px] rounded-md border px-3.5 py-2 text-sm"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-hairline)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={actionsLocked}
                  className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-md px-5 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-60"
                  style={{
                    backgroundColor: "var(--btn-primary-bg)",
                    color: "var(--btn-primary-text)",
                  }}
                >
                  {busyAction === "erasure-request"
                    ? "Sending code..."
                    : "Send confirmation code"}
                </button>
                <button
                  type="button"
                  onClick={() => setErasureStep("confirm")}
                  className="inline-flex min-h-[44px] cursor-pointer items-center px-2 text-xs underline underline-offset-4"
                  style={{ color: "var(--text-muted)" }}
                >
                  I already have a confirmation code
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleConfirmErasure} className="flex max-w-md flex-col gap-4">
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                {erasureExpiresInSeconds
                  ? `Confirmation code active for ${Math.max(1, Math.round(erasureExpiresInSeconds / 60))} minutes.`
                  : "Enter the single-use confirmation token sent to your email."}
              </p>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="erasure-token" className="text-sm font-medium">
                  Confirmation code
                </label>
                <input
                  id="erasure-token"
                  name="token"
                  type="text"
                  autoComplete="one-time-code"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste confirmation token"
                  className="min-h-[44px] rounded-md border px-3.5 py-2 font-mono text-sm"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-hairline)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="erasure-confirm-phrase" className="text-sm font-medium">
                  Type DELETE to confirm
                </label>
                <input
                  id="erasure-confirm-phrase"
                  name="confirmPhrase"
                  type="text"
                  autoComplete="off"
                  required
                  value={confirmPhrase}
                  onChange={(e) => setConfirmPhrase(e.target.value)}
                  placeholder="DELETE"
                  className="min-h-[44px] rounded-md border px-3.5 py-2 font-mono text-sm"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-hairline)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={actionsLocked || confirmPhrase.trim() !== "DELETE"}
                  className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-md px-5 py-2.5 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                  style={{
                    backgroundColor: "var(--btn-primary-bg)",
                    color: "var(--btn-primary-text)",
                  }}
                >
                  {busyAction === "erasure-confirm"
                    ? "Deleting account..."
                    : "Permanently delete account"}
                </button>
                <button
                  type="button"
                  disabled={actionsLocked}
                  onClick={() => {
                    setErasureStep("request");
                    setToken("");
                    setConfirmPhrase("");
                  }}
                  className="inline-flex min-h-[44px] cursor-pointer items-center rounded-md border px-3.5 py-2 text-sm"
                  style={{
                    borderColor: "var(--border-hairline)",
                    color: "var(--text-muted)",
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>
        </div>
      </div>
    </main>
  );
}
