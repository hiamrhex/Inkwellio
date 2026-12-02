import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { hasSessionCookie, isPrefetch, proxy } from "../src/proxy";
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

describe("WP9 Step 2: proxy entry redirect", () => {
  it("redirects a signed-in visitor from / to /feed", () => {
    const res = proxy(req("/", { cookies: { "__Host-session_token": "abc" } }));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/feed");
  });

  it("redirects signed-in /sign-in and /sign-up to /feed", () => {
    for (const p of ["/sign-in", "/sign-up"]) {
      const res = proxy(req(p, { cookies: { "session_token.0": "abc" } }));
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toContain("/feed");
    }
  });

  it("leaves a guest on / (no redirect)", () => {
    const res = proxy(req("/"));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("skips prefetch requests even with a session cookie", () => {
    const res = proxy(
      req("/", {
        cookies: { "__Host-session_token": "abc" },
        headers: { "next-router-prefetch": "1" },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("does not touch non-entry paths", () => {
    const res = proxy(req("/feed", { cookies: { "__Host-session_token": "abc" } }));
    expect(res.status).toBe(200);
  });

  it("detects prefetch and session cookies", () => {
    expect(
      isPrefetch(req("/", { headers: { "next-router-prefetch": "1" } })),
    ).toBe(true);
    expect(isPrefetch(req("/"))).toBe(false);
    expect(hasSessionCookie(req("/", { cookies: { "__Host-session_token": "x" } }))).toBe(
      true,
    );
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
    expect(html).toContain("All topics");
    expect(html).toContain("Follow @half-space to read");
    expect(html).toContain("3 comments");
    expect(html).toContain("Tune feed");
    expect(html).toContain("Home");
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
});