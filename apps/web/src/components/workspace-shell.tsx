"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { InkwellioLogo, SquircleClipDef, ThemeToggle } from "@inkwellio/ui";
import { requestJson } from "./studio/api";

export type WorkspacePath =
  | "/feed"
  | "/topics"
  | "/search"
  | "/dashboard"
  | "/studio"
  | "/settings/privacy";

export type DashboardFilter = "all" | "draft" | "published" | "deleted";

interface WorkspacePublication {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
}

const READING_NAV = [
  { label: "Feed", href: "/feed" as const },
  { label: "Topics", href: "/topics" as const },
  { label: "Search", href: "/search" as const },
] as const;

const WRITING_FILTERS: ReadonlyArray<{
  readonly label: string;
  readonly value: DashboardFilter;
}> = [
  { label: "All", value: "all" },
  { label: "Drafts", value: "draft" },
  { label: "Published", value: "published" },
  { label: "Trash", value: "deleted" },
];

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]";

/**
 * Signed-in app shell (WP9 Step 2).
 *
 * One 240px sticky sidebar for every signed-in surface: Reading (feed, topics,
 * search) and Writing (dashboard + quiet status filters, settings). Mobile gets
 * a 60px sticky top bar and an Escape-dismissible drawer. Every destination is
 * a real route; the publication badge reads live data from `/api/publications`.
 * There are no marketing links in this shell.
 */
export function WorkspaceShell({
  activePath,
  activeFilter,
  children,
}: {
  readonly activePath?: WorkspacePath;
  readonly activeFilter?: DashboardFilter;
  readonly children?: ReactNode;
}) {
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [publication, setPublication] = useState<WorkspacePublication | null>(null);
  const [creating, setCreating] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const drawerToggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    void requestJson<{ publications: WorkspacePublication[] }>("/api/publications").then(
      (res) => {
        if (cancelled || !res.ok) return;
        setPublication(res.data.publications?.[0] ?? null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDrawerOpen(false);
        drawerToggleRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  async function createPost() {
    if (creating) return;
    setCreating(true);
    setNotice(null);

    let target = publication;
    if (target === null) {
      const listed = await requestJson<{ publications: WorkspacePublication[] }>(
        "/api/publications",
      );
      if (listed.ok) {
        target = listed.data.publications?.[0] ?? null;
        setPublication(target);
      }
    }

    if (target === null) {
      setCreating(false);
      setDrawerOpen(false);
      router.push("/dashboard");
      return;
    }

    const created = await requestJson<{ id: string }>("/api/posts", {
      method: "POST",
      body: JSON.stringify({ publicationId: target.id }),
    });
    setCreating(false);

    if (!created.ok) {
      setNotice("Could not start a new post. Try again from the dashboard.");
      return;
    }

    setDrawerOpen(false);
    router.push(`/studio/${encodeURIComponent(created.data.id)}`);
  }

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch("/api/auth/sign-out", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
      });
    } catch {
      // A missing network still ends the local session below.
    } finally {
      setSigningOut(false);
      router.push("/sign-in");
      router.refresh();
    }
  }

  const writingActive =
    activePath === "/dashboard" || activePath === "/studio";

  const closeDrawer = () => setDrawerOpen(false);

  return (
    <>
      <SquircleClipDef />
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div className="workspace-shell">
        <header className="workspace-topbar">
          <button
            ref={drawerToggleRef}
            type="button"
            className="workspace-icon-btn"
            aria-expanded={drawerOpen}
            aria-controls="workspace-sidebar"
            aria-label={drawerOpen ? "Close app menu" : "Open app menu"}
            onClick={() => setDrawerOpen((open) => !open)}
          >
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path
                d={drawerOpen ? "M4 4l10 10M14 4L4 14" : "M3 5h12M3 9h12M3 13h12"}
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>

          <Link
            href="/feed"
            className="workspace-topbar-brand"
            aria-label="Inkwellio feed"
            onClick={closeDrawer}
          >
            <InkwellioLogo size={20} />
            <span>Inkwellio</span>
          </Link>
        </header>

        <div className="workspace-shell-body">
          <aside
            id="workspace-sidebar"
            className="workspace-sidebar"
            data-open={drawerOpen ? "true" : "false"}
            aria-label="App"
          >
            <div className="workspace-sidebar-head">
              <Link href="/feed" className="workspace-brand" aria-label="Inkwellio feed">
                <InkwellioLogo size={22} />
                <span>Inkwellio</span>
              </Link>
              {publication !== null ? (
                <Link
                  href={`/@${encodeURIComponent(publication.slug)}`}
                  className="workspace-pub-badge workspace-pub-badge-link"
                >
                  <span className="workspace-pub-name">{publication.name}</span>
                  <span className="workspace-pub-handle">@{publication.slug}</span>
                </Link>
              ) : (
                <div className="workspace-pub-badge">
                  <span className="workspace-pub-name">Your publication</span>
                  <span className="workspace-pub-handle">Not created yet</span>
                </div>
              )}
            </div>

            <nav className="workspace-nav" aria-label="App navigation">
              <p className="workspace-nav-label">Reading</p>
              <ul className="workspace-nav-list">
                {READING_NAV.map((item) => {
                  const isActive = activePath === item.href;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className="workspace-nav-link"
                        data-active={isActive ? "true" : undefined}
                        aria-current={isActive ? "page" : undefined}
                        onClick={closeDrawer}
                      >
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>

              <p className="workspace-nav-label">Writing</p>
              <ul className="workspace-nav-list">
                <li>
                  <Link
                    href="/dashboard"
                    className="workspace-nav-link"
                    data-active={writingActive ? "true" : undefined}
                    aria-current={writingActive ? "page" : undefined}
                    onClick={closeDrawer}
                  >
                    Dashboard
                  </Link>
                </li>
              </ul>

              <ul
                className="workspace-filter-list"
                aria-label="Filter your posts"
              >
                {WRITING_FILTERS.map((filter) => {
                  const isActive =
                    writingActive && activeFilter === filter.value;
                  return (
                    <li key={filter.value}>
                      <Link
                        href={`/dashboard?filter=${filter.value}`}
                        className="workspace-filter-link"
                        data-active={isActive ? "true" : undefined}
                        aria-current={isActive ? "true" : undefined}
                        onClick={closeDrawer}
                      >
                        {filter.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>

              <ul className="workspace-nav-list">
                <li>
                  <Link
                    href="/settings/privacy"
                    className="workspace-nav-link"
                    data-active={
                      activePath === "/settings/privacy" ? "true" : undefined
                    }
                    aria-current={
                      activePath === "/settings/privacy" ? "page" : undefined
                    }
                    onClick={closeDrawer}
                  >
                    Settings
                  </Link>
                </li>
              </ul>

              <button
                type="button"
                className="workspace-new-post"
                onClick={() => void createPost()}
                disabled={creating}
              >
                {creating ? "Starting…" : "New post"}
              </button>
            </nav>

            {notice !== null ? (
              <p className="workspace-sidebar-notice" role="alert">
                {notice}
              </p>
            ) : null}

            <footer className="workspace-sidebar-footer">
              <div className="workspace-sidebar-utilities">
                <ThemeToggle />
                <span className="workspace-sidebar-utility-label">Theme</span>
              </div>
              <button
                type="button"
                className={`workspace-signout ${FOCUS_RING}`}
                onClick={() => void signOut()}
                disabled={signingOut}
              >
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
            </footer>
          </aside>

          {drawerOpen ? (
            <button
              type="button"
              className="workspace-drawer-scrim"
              aria-label="Close app menu"
              onClick={closeDrawer}
            />
          ) : null}

          <div className="workspace-canvas">{children}</div>
        </div>
      </div>
    </>
  );
}
