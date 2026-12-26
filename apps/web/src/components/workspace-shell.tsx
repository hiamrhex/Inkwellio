"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { InkwellioLogo, SquircleClipDef } from "@inkwellio/ui";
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

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]";

const THEME_KEY = "inkwellio-theme";

function applyAppearance(mode: string) {
  const resolved = mode === "system"
    ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : mode;
  document.documentElement.setAttribute("data-theme", resolved);
}

export function WorkspaceAppearance({ label = "Appearance" }: { readonly label?: string }) {
  const control = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const input = control.current;
    if (!input) return;
    const sync = () => {
      try {
        const saved = window.localStorage.getItem(THEME_KEY);
        input.value = saved === "light" || saved === "dark" ? saved : "system";
      } catch {
        input.value = "system";
      }
    };
    sync();
    window.addEventListener("inkwellio-appearance-change", sync);
    const followSystem = () => {
      if (input.value === "system") applyAppearance("system");
    };
    media.addEventListener("change", followSystem);
    return () => {
      media.removeEventListener("change", followSystem);
      window.removeEventListener("inkwellio-appearance-change", sync);
    };
  }, []);

  return (
    <label className="workspace-appearance">
      {label}
      <select
        ref={control}
        defaultValue="system"
        onChange={(event) => {
          const mode = event.currentTarget.value;
          applyAppearance(mode);
          try {
            window.localStorage.setItem(THEME_KEY, mode);
            window.dispatchEvent(new Event("inkwellio-appearance-change"));
          } catch {}
        }}
      >
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}

/**
 * Signed-in app shell (WP9 Step 2).
 *
 * One 240px sticky sidebar for every signed-in surface: Reading (feed, topics,
 * search) and Writing (dashboard, settings). Mobile gets
 * a 60px sticky top bar and an Escape-dismissible drawer. Every destination is
 * a real route; the publication badge reads live data from `/api/publications`.
 * There are no marketing links in this shell.
 */
export function WorkspaceShell({
  activePath,
  children,
}: {
  readonly activePath?: WorkspacePath;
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
    activePath === "/dashboard" || activePath === "/studio" || activePath === "/settings/privacy";

  const closeDrawer = () => setDrawerOpen(false);

  return (
    <>
      <SquircleClipDef />
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div className="workspace-shell" data-workspace-view={activePath === "/feed" ? "feed" : undefined}>
        <header className="workspace-topbar">
          <Link href="/feed" className="workspace-topbar-brand" aria-label="Inkwellio feed" onClick={closeDrawer}>
            <InkwellioLogo size={20} />
            <span>Inkwellio</span>
          </Link>
          <nav className="workspace-modes" aria-label="Workspace">
            <Link href="/feed" aria-current={!writingActive ? "true" : undefined} onClick={closeDrawer}>Read</Link>
            <Link href="/dashboard" aria-current={writingActive ? "true" : undefined} onClick={closeDrawer}>Write</Link>
          </nav>
          <div className="workspace-masthead-actions">
            {activePath === "/feed" ? (
              <Link href="/search" className="workspace-feed-search" aria-label="Search posts">
                <span aria-hidden="true" className="workspace-search-mark" />
              </Link>
            ) : null}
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
          </div>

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

              {!writingActive ? (
                <button
                  type="button"
                  className="workspace-new-post"
                  onClick={() => void createPost()}
                  disabled={creating}
                >
                  {creating ? "Starting…" : "New post"}
                </button>
              ) : null}
            </nav>

            {notice !== null ? (
              <p className="workspace-sidebar-notice" role="alert">
                {notice}
              </p>
            ) : null}

            <footer className="workspace-sidebar-footer">
              <WorkspaceAppearance />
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

          <div className="workspace-canvas">
            {!writingActive ? (
              <nav className="workspace-reading-links" aria-label="Read">
                {READING_NAV.map(({ href, label }) => (
                  <Link key={href} href={href} aria-current={activePath === href ? "page" : undefined}>
                    {label}
                  </Link>
                ))}
              </nav>
            ) : null}
            {children}
          </div>
        </div>
      </div>
    </>
  );
}
