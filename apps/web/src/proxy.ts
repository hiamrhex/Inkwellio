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
 * Cookie-only session presence check. Better Auth prefixes the cookie with
 * `__Host-` in this app and may split large values into `.0`, `.1` chunks, so
 * match the suffix rather than one exact name.
 */
export function hasSessionCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some((cookie) => {
    const name = cookie.name;
    return (
      name === SESSION_COOKIE_NAME ||
      name.startsWith(`${SESSION_COOKIE_NAME}.`) ||
      name.endsWith(`-${SESSION_COOKIE_NAME}`) ||
      name.includes(`-${SESSION_COOKIE_NAME}.`)
    );
  });
}

export function proxy(request: NextRequest): NextResponse {
  if (!AUTH_ENTRY_PATHS.has(request.nextUrl.pathname)) {
    return NextResponse.next();
  }
  if (isPrefetch(request) || !hasSessionCookie(request)) {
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
