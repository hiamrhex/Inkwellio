import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic, cookie-only auth entry redirect (WP9 Step 2).
 *
 * `/`, `/sign-in` and `/sign-up` are the only routes where a signed-in visitor
 * has nothing to do. When a Better Auth session cookie is present we send them
 * to `/feed` before rendering. This is deliberately *not* authorization: the
 * cookie can be stale or forged, and every Server Component and API route still
 * resolves the session authoritatively with `getSession()`.
 *
 * Because the cookie is only a hint, a stale/revoked session must not trap the
 * reader. Every guarded page (`/feed`, `/dashboard`, `/settings/privacy`,
 * `/studio/[postId]`) redirects an unresolved session to `/sign-in?next=...`,
 * so a request that carries `next` renders the form even while the cookie is
 * still present. That escape is stateless, needs no client storage, and still
 * works when cookies are blocked. A test asserts that every sign-in redirect in
 * `apps/web/src` carries `next`, so the loop cannot come back.
 *
 * Prefetch requests are skipped so an in-page `<Link href="/">` never triggers
 * a navigation the reader did not ask for.
 */

const AUTH_ENTRY_PATHS: ReadonlySet<string> = new Set(["/", "/sign-in", "/sign-up"]);

const SESSION_COOKIE_NAME = "session_token";

/** True when the request is a Next.js prefetch/data fetch rather than a visit. */
export function isPrefetch(request: NextRequest): boolean {
  if (request.headers.get("next-router-prefetch") !== null) return true;
  if (request.headers.get("x-nextjs-data") !== null) return true;
  const purpose = request.headers.get("purpose") ?? request.headers.get("sec-purpose");
  return purpose !== null && /prefetch/i.test(purpose);
}

/**
 * Better Auth names the cookie `${securePrefix}${cookiePrefix}.${name}`. This
 * app sets `useSecureCookies: true` and `cookiePrefix: "__Host-"`, so the real
 * name is `__Secure-__Host-.session_token`; large values may be split into
 * `.0`, `.1`, ... chunks. Match that shape exactly instead of guessing at
 * prefixes, so a `session_data` or `dont_remember` cookie never counts.
 */
export function isSessionCookieName(name: string): boolean {
  const marker = `.${SESSION_COOKIE_NAME}`;
  const markerIndex = name.lastIndexOf(marker);
  if (markerIndex === -1) {
    return name === SESSION_COOKIE_NAME;
  }
  const suffix = name.slice(markerIndex + marker.length);
  return suffix === "" || /^\.\d+$/.test(suffix);
}

/** Cookie-only session presence check. */
export function hasSessionCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some((cookie) => isSessionCookieName(cookie.name));
}

export function proxy(request: NextRequest): NextResponse {
  if (!AUTH_ENTRY_PATHS.has(request.nextUrl.pathname)) {
    return NextResponse.next();
  }

  if (isPrefetch(request) || !hasSessionCookie(request)) {
    return NextResponse.next();
  }

  // A guarded page already decided this session is unusable and sent the reader
  // here with a target. Render the form; bouncing again is the infinite loop.
  if (request.nextUrl.searchParams.has("next")) {
    return NextResponse.next();
  }

  const target = request.nextUrl.clone();
  target.pathname = "/feed";
  target.search = "";
  return NextResponse.redirect(target);
}

export const config = {
  matcher: ["/", "/sign-in", "/sign-up"],
};
