/**
 * `/feed` is the signed-in reading home. The page itself resolves the session
 * and redirects guests to `/sign-in?next=%2Ffeed`; the feed API stays public
 * for `for_you` and `latest`, and requires a session for `following`.
 */
export const policy = "authenticated";
