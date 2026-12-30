import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { hasSessionCookie, isPrefetch, proxy } from "../src/proxy";
import { WorkspaceAppearance } from "../src/components/workspace-shell";
import { FeedView } from "../src/components/feed/feed-view";
import { CommentsSection } from "../src/components/comments/comments-section";
import { SignUpForm } from "../src/app/sign-up/sign-up-form";
import { ResetPasswordForm } from "../src/app/reset-password/reset-password-form";
import {
  MIN_PASSWORD_LENGTH,
  PASSWORD_HINT,
  PASSWORD_POLICY_MESSAGE,
} from "../src/components/auth/auth-form-utils";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(testDir, "..", "..", "..");

function req(input: string, init?: { cookies?: Record<string, string>; headers?: Record<string, string> }) {
  const url = new URL(input, "http://localhost:3000");
  const headers = new Headers(init?.headers);
  if (init?.cookies) {
    for (const [name, value] of Object.entries(init.cookies)) {
      headers.append("cookie", `${name}=${value}`);
    }
  }
  return new NextRequest(url, { headers });
}

/**
 * The exact name Better Auth issues here: `${securePrefix}${cookiePrefix}.${name}`
 * with `useSecureCookies: true` and `cookiePrefix: "__Host-"`.
 */
const REAL_SESSION_COOKIE = "__Secure-__Host-.session_token";

describe("WP9 Step 2: proxy entry redirect", () => {
  it("redirects a signed-in visitor from / to /feed using the real cookie name", () => {
    const res = proxy(req("/", { cookies: { [REAL_SESSION_COOKIE]: "abc" } }));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/feed");
  });

  it("redirects signed-in /sign-in and /sign-up, including chunked cookies", () => {
    for (const p of ["/sign-in", "/sign-up"]) {
      for (const name of [REAL_SESSION_COOKIE, `${REAL_SESSION_COOKIE}.0`]) {
        const res = proxy(req(p, { cookies: { [name]: "abc" } }));
        expect(res.status).toBe(307);
        expect(res.headers.get("location")).toContain("/feed");
      }
    }
  });

  it("terminates a stale-cookie cycle on the guard's ?next= redirect", () => {
    const stale = { [REAL_SESSION_COOKIE]: "revoked-token" };

    // 1. A plain entry visit bounces once to /feed.
    const first = proxy(req("/sign-in", { cookies: stale }));
    expect(first.status).toBe(307);
    expect(first.headers.get("location")).toContain("/feed");

    // 2. /feed cannot validate the session, so it redirects to
    //    /sign-in?next=%2Ffeed. That request must render the form; this is the
    //    only thing that stops the cycle, and it needs no cookie of its own.
    const second = proxy(req("/sign-in?next=%2Ffeed", { cookies: stale }));
    expect(second.status).toBe(200);
    expect(second.headers.get("location")).toBeNull();

    // 3. Without `next` the same cookie still bounces, which is what makes the
    //    assertion above meaningful rather than vacuous.
    const third = proxy(req("/sign-in", { cookies: stale }));
    expect(third.status).toBe(307);
  });

  it("requires every sign-in redirect in the app to carry a next target", () => {
    const roots = [
      "apps/web/src/app/feed/page.tsx",
      "apps/web/src/app/dashboard/page.tsx",
      "apps/web/src/app/settings/privacy/page.tsx",
      "apps/web/src/app/studio/[postId]/page.tsx",
    ];
    for (const rel of roots) {
      const src = readFileSync(path.join(root, rel), "utf8");
      const redirects = src.match(/redirect\(\s*[`"]\/sign-in[^`"]*[`"]/g) ?? [];
      expect(redirects.length, `${rel} has no sign-in redirect`).toBeGreaterThan(0);
      for (const call of redirects) {
        expect(call, `${rel} redirects to /sign-in without next=: ${call}`).toContain(
          "next=",
        );
      }
    }
  });

  it("renders /sign-in?next=... even with a stale cookie", () => {
    const res = proxy(
      req("/sign-in?next=%2Ffeed", { cookies: { [REAL_SESSION_COOKIE]: "revoked" } }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("still redirects a fresh visit to /sign-in with a valid-looking cookie", () => {
    const res = proxy(req("/sign-in", { cookies: { [REAL_SESSION_COOKIE]: "abc" } }));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/feed");
  });

  it("leaves a guest on / (no redirect)", () => {
    const res = proxy(req("/"));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("skips prefetch requests even with a session cookie", () => {
    const res = proxy(
      req("/", {
        cookies: { [REAL_SESSION_COOKIE]: "abc" },
        headers: { "next-router-prefetch": "1" },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("does not touch non-entry paths", () => {
    const res = proxy(req("/feed", { cookies: { [REAL_SESSION_COOKIE]: "abc" } }));
    expect(res.status).toBe(200);
  });

  it("matches only session_token shapes, not sibling auth cookies", () => {
    expect(isPrefetch(req("/", { headers: { "next-router-prefetch": "1" } }))).toBe(true);
    expect(isPrefetch(req("/"))).toBe(false);

    for (const name of [
      REAL_SESSION_COOKIE,
      `${REAL_SESSION_COOKIE}.0`,
      `${REAL_SESSION_COOKIE}.12`,
    ]) {
      expect(hasSessionCookie(req("/", { cookies: { [name]: "x" } }))).toBe(true);
    }
    for (const name of [
      "__Secure-__Host-.session_data",
      "dont_remember",
      "not_session_token",
      "session_token_extra",
    ]) {
      expect(hasSessionCookie(req("/", { cookies: { [name]: "x" } }))).toBe(false);
    }
    expect(hasSessionCookie(req("/"))).toBe(false);
  });

  it("scopes the matcher to the three auth-entry paths only", () => {
    const src = readFileSync(path.join(root, "apps/web/src/proxy.ts"), "utf8");
    expect(src).toContain('matcher: ["/", "/sign-in", "/sign-up"]');
  });
});

describe("WP9 Step 2: followers_only unlock never leaks the body", () => {
  const src = readFileSync(
    path.join(root, "apps/web/src/app/p/[handle]/[slug]/page.tsx"),
    "utf8",
  );
  const readerReads = readFileSync(
    path.join(root, "apps/web/src/modules/site/reader-reads.ts"),
    "utf8",
  );

  it("re-resolves a locked post live for a signed-in reader", () => {
    expect(readerReads).toContain("cached.post.locked === true");
    expect(readerReads).toContain("loadPublicPost(handle, slug");
    expect(readerReads).toContain("actorId");
  });

  it("renders the full body only on the unlocked branch", () => {
    expect(src).toContain("MarkdownRenderer content={post.bodyMarkdown}");
    expect(src).toContain("post.locked === true");
    expect(src).toContain("post-gate");
  });

  it("never emits the raw body through metadata or dangerouslySetInnerHTML", () => {
    expect(src).not.toContain("dangerouslySetInnerHTML");
    expect(src).not.toContain("generateMetadata");
  });
});

describe("WP9 Step 2: feed / follow / comments UI contract", () => {
  const posts = [
    {
      id: "p1",
      title: "A locked piece",
      slug: "a-locked-piece",
      excerpt: "Short excerpt",
      publishedAt: "2026-11-01T00:00:00.000Z",
      visibility: "followers_only" as const,
      locked: true,
      accessReason: "followers_only" as const,
      topics: [{ slug: "tactics", name: "Tactics" }],
      commentCount: 3,
      publication: {
        id: "pub1",
        name: "Half Space",
        slug: "half-space",
        isFollowing: false,
        followerCount: 12,
      },
    },
  ];

  it("renders tabs, topic pills, lock gate and comment count", () => {
    const html = renderToStaticMarkup(
      createElement(FeedView, {
        initialPosts: posts,
        initialNextCursor: null,
        initialTab: "for_you",
        preferences: { topicSlugs: [], defaultTab: "for_you" },
        topics: [{ slug: "tactics", name: "Tactics" }],
        ownPublicationSlug: null,
      }),
    );
    expect(html).toContain("For you");
    expect(html).toContain("Following");
    expect(html).toContain("Latest");
    expect(html).not.toContain('aria-label="Filter by topic"');
    expect(html).toContain("Follow @half-space to read");
    expect(html).toContain("3 comments");
    expect(html).toContain("Feed settings");
    expect(html).not.toContain("Search posts");
    expect(html).toContain('<h1 class="sr-only">Feed</h1>');
    expect(html).toMatch(/class="feed-toolbar">.*role="tablist".*feed-tune-toggle.*<\/header>/);
    expect(html).not.toContain("feed-card-marker");
  });

  it("names feed follow controls by publication and marks pending actions busy", () => {
    const html = renderToStaticMarkup(
      createElement(FeedView, {
        initialPosts: posts,
        initialNextCursor: null,
        initialTab: "for_you",
        preferences: { topicSlugs: [], defaultTab: "for_you" },
        topics: [{ slug: "tactics", name: "Tactics" }],
        ownPublicationSlug: null,
      }),
    );
    expect(html).toContain('aria-label="Follow Half Space"');

    const src = readFileSync(
      path.join(root, "apps/web/src/components/feed/feed-view.tsx"),
      "utf8",
    );
    expect(src).toContain("aria-busy={followPending ? true : undefined}");
    expect(src).toContain("aria-busy={loadingMore ? true : undefined}");
  });

  it("hides the Follow toggle on the reader's own publication", () => {
    const html = renderToStaticMarkup(
      createElement(FeedView, {
        initialPosts: posts.map((p) => ({
          ...p,
          publication: { ...p.publication, slug: "mine" },
        })),
        initialNextCursor: null,
        initialTab: "for_you",
        preferences: { topicSlugs: [], defaultTab: "for_you" },
        topics: [],
        ownPublicationSlug: "mine",
      }),
    );
    expect(html).not.toContain("feed-follow");
  });

  it("renders a helpful empty state for For you and Latest, not only Following", () => {
    const base = {
      initialPosts: [],
      initialNextCursor: null,
      preferences: { topicSlugs: [], defaultTab: "for_you" as const },
      topics: [],
      ownPublicationSlug: null,
    };

    const forYou = renderToStaticMarkup(
      createElement(FeedView, { ...base, initialTab: "for_you" as const }),
    );
    expect(forYou).toContain("Your feed is quiet");
    expect(forYou).toContain("Feed settings");

    const latest = renderToStaticMarkup(
      createElement(FeedView, { ...base, initialTab: "latest" as const }),
    );
    expect(latest).toContain("No posts yet");
    expect(latest).toContain("Browse topics");

    const following = renderToStaticMarkup(
      createElement(FeedView, { ...base, initialTab: "following" as const }),
    );
    expect(following).toContain("Nothing here yet");
  });

  it("renders comments as escaped text with a 2000-char composer", () => {
    const html = renderToStaticMarkup(
      createElement(CommentsSection, {
        postId: "p1",
        publicationHandle: "half-space",
        postPath: "/p/half-space/a-locked-piece",
        viewerUserId: "u1",
        publicationOwnerId: "owner1",
        locked: false,
        initialComments: [
          {
            id: "c1",
            postId: "p1",
            authorUserId: "u2",
            authorName: "Reader",
            body: "<script>alert(1)</script>",
            createdAt: "2026-11-02T00:00:00.000Z",
          },
        ],
      }),
    );
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain('maxLength="2000"');
    expect(html).toContain("Discussion");
    expect(html).toContain("2 Nov 2026");
    expect(html).not.toContain(">2026-11-02<");
  });

  it("locks every delete action while one comment deletion is in flight", () => {
    const src = readFileSync(
      path.join(root, "apps/web/src/components/comments/comments-section.tsx"),
      "utf8",
    );
    expect(src).toContain("disabled={deletingId !== null}");
    expect(src).toContain("aria-busy={deletingId === comment.id ? true : undefined}");
    expect(src).not.toContain("disabled={deletingId === comment.id}");
  });

  it("keeps a live status region for posted and deleted comments", () => {
    const html = renderToStaticMarkup(
      createElement(CommentsSection, {
        postId: "p1",
        publicationHandle: "half-space",
        postPath: "/p/half-space/a-locked-piece",
        viewerUserId: "u1",
        publicationOwnerId: "owner1",
        locked: false,
        initialComments: [],
      }),
    );
    expect(html).toContain('role="status"');

    const src = readFileSync(
      path.join(root, "apps/web/src/components/comments/comments-section.tsx"),
      "utf8",
    );
    expect(src).toContain('setStatus("Comment posted.")');
    expect(src).toContain('setStatus("Comment deleted.")');
    expect(src).toContain("const [status, setStatus] = useState");
  });

  it("names each delete button after its comment author", () => {
    const html = renderToStaticMarkup(
      createElement(CommentsSection, {
        postId: "p1",
        publicationHandle: "half-space",
        postPath: "/p/half-space/a-locked-piece",
        viewerUserId: "owner1",
        publicationOwnerId: "owner1",
        locked: false,
        initialComments: [
          {
            id: "c1",
            postId: "p1",
            authorUserId: "u2",
            authorName: "Reader",
            body: "First thought.",
            createdAt: "2026-11-02T00:00:00.000Z",
          },
          {
            id: "c2",
            postId: "p1",
            authorUserId: "u3",
            authorName: "Editor",
            body: "Second thought.",
            createdAt: "2026-11-03T00:00:00.000Z",
          },
        ],
      }),
    );
    expect(html).toContain('aria-label="Delete comment by Reader"');
    expect(html).toContain('aria-label="Delete comment by Editor"');
  });

  it("shows the sign-in prompt for guests and hides the composer", () => {
    const html = renderToStaticMarkup(
      createElement(CommentsSection, {
        postId: "p1",
        publicationHandle: "half-space",
        postPath: "/p/half-space/a-locked-piece",
        viewerUserId: null,
        publicationOwnerId: "owner1",
        locked: false,
        initialComments: [],
      }),
    );
    expect(html).toContain("Sign in to join the discussion");
    expect(html).not.toContain("comment-composer");
  });

  it("FollowButton sends guests to sign-in with a next param and shows 'Your publication' for the owner", () => {
    const src = readFileSync(
      path.join(root, "apps/web/src/components/follow-button.tsx"),
      "utf8",
    );
    expect(src).toContain("/sign-in?next=${encodeURIComponent(signInNext)}");
    expect(src).toContain("Your publication");
    expect(src).toContain("router.refresh()");
  });

  it("FollowButton announces follower counts and names follow failures clearly", () => {
    const src = readFileSync(
      path.join(root, "apps/web/src/components/follow-button.tsx"),
      "utf8",
    );
    expect(src).toContain('className="follow-count" aria-live="polite"');
    expect(src).toContain("aria-busy={pending ? true : undefined}");
    expect(src).toContain("Could not update follow. Try again.");
    expect(src).not.toContain(">Try again<");
  });
});

describe("WP9 Step 2: sign-up / reset surface the exact server password message", () => {
  it("uses a 10-char minimum and the passphrase hint", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(10);
    expect(PASSWORD_HINT).toBe(
      "At least 10 characters — passphrases with spaces work well",
    );
    expect(PASSWORD_POLICY_MESSAGE).toBe(
      "Use at least 10 characters. Passphrases with spaces are welcome.",
    );
  });

  it("sign-up renders the policy hint", () => {
    const html = renderToStaticMarkup(createElement(SignUpForm));
    expect(html).toContain(PASSWORD_HINT);
    expect(html).toContain('minLength="10"');
  });

  it("reset renders the policy hint", () => {
    const html = renderToStaticMarkup(createElement(ResetPasswordForm, { token: "tok" }));
    expect(html).toContain(PASSWORD_HINT);
  });

  it("both password forms promise the enforced 10-character minimum in the placeholder", () => {
    const resetHtml = renderToStaticMarkup(createElement(ResetPasswordForm, { token: "tok" }));
    expect(resetHtml).toContain('placeholder="At least 10 characters"');
    expect(resetHtml).not.toContain('placeholder="At least 8 characters"');

    const signUpHtml = renderToStaticMarkup(createElement(SignUpForm));
    expect(signUpHtml).toContain('placeholder="At least 10 characters"');
  });

  it("the reset page subtitle names the range the server enforces", () => {
    const src = readFileSync(
      path.join(root, "apps/web/src/app/reset-password/page.tsx"),
      "utf8",
    );
    expect(src).toContain("between 10 and 128 characters");
    expect(src).not.toContain("between 8 and 128");
  });
});
describe("WP9 reading surfaces: classes are styled and controls meet the 44px target", () => {
  const css = readFileSync(path.join(root, "apps/web/src/app/globals.css"), "utf8");

  it("has a rule for every follow / gate / discussion class the components render", () => {
    const sources = [
      "apps/web/src/components/follow-button.tsx",
      "apps/web/src/components/comments/comments-section.tsx",
      "apps/web/src/app/p/[handle]/page.tsx",
      "apps/web/src/app/p/[handle]/[slug]/page.tsx",
    ].map((rel) => readFileSync(path.join(root, rel), "utf8"));

    const designClass =
      /(?<![/\w-])(?:follow-[a-z-]+|post-gate[a-z-]*|post-lock-[a-z-]+|comments?-[a-z-]+)/g;
    const classes = new Set<string>();
    for (const raw of sources) {
      // Drop import paths and element ids so only rendered class names remain.
      const src = raw
        .replace(/^\s*import .*$/gm, "")
        .replace(/\b(?:id|htmlFor|aria-labelledby|aria-controls|aria-describedby)="[^"]*"/g, "");
      for (const match of src.matchAll(designClass)) classes.add(match[0]);
    }

    // Guard against the Step 3 regression: markup shipped with no rules at all.
    expect(classes.size).toBeGreaterThan(15);
    for (const cls of classes) {
      expect(
        new RegExp(`\\.${cls}(?![\\w-])`).test(css),
        `${cls} is rendered but has no rule in globals.css`,
      ).toBe(true);
    }
  });

  it("keeps dashboard filters, feed pills and reading controls at the 44px tap target", () => {
    const controls = [
      ".ghost-filter-pill",
      ".feed-follow",
      ".follow-button",
      ".comment-submit",
      ".comment-delete",
    ];
    for (const selector of controls) {
      const start = css.indexOf(`${selector} {`);
      expect(start, `${selector} rule is missing`).toBeGreaterThan(-1);
      const block = css.slice(start, css.indexOf("}", start));
      expect(block, `${selector} is below the 44px tap target`).toMatch(
        /min-height:\s*44px/,
      );
    }
  });
});

it("offers all three appearance modes as native radio options", () => {
  const html = renderToStaticMarkup(createElement(WorkspaceAppearance, { label: "Theme" }));
  expect(html).toContain("<legend>Theme</legend>");
  expect(html.match(/type="radio"/g)).toHaveLength(3);
  expect(html).toMatch(/checked="" value="system"/);
  expect(html).not.toContain("<select");
});
