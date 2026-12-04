# EVIDENCE LEDGER — WP8 BREAK + RAISE

**Unverified.** Every entry below names the exact command or file that produced
it. Claims without a command or `file:line` are not evidence and are not made
here. Live-provider behaviour is `Unverified`.

## A. Commits and scope

| ID | Command / source | Trimmed result |
| --- | --- | --- |
| E-001 | `git log -n 3 --oneline` | `c821d5d test(routes): enforce the API guard matrix and pin fallback behaviour`; `59bc30a fix(identity): close the three logged backend defects plus the health-check client leak`; `28914a5 Merge pull request #35 ...` |
| E-002 | `git diff --name-only origin/main..HEAD` | checked in Milestone D; must contain only `apps/web/src/{kernel,modules,app/api}/**`, `apps/web/tests/**`, `docs/**` |
| E-003 | `git status --short` at handoff | 9 modified files, no untracked secret or dependency file |

## B. Fixed defects

| ID | Source | Evidence |
| --- | --- | --- |
| E-010 | `apps/web/src/modules/identity/index.ts:74` | `trustedOrigins: Array.from(new Set([baseURL, ...(env.BETTER_AUTH_TRUSTED_ORIGINS ?? [])]))` — was `[baseURL]` |
| E-011 | `apps/web/src/modules/identity/index.ts:183` | `rateLimit: { enabled: false }` with the reason recorded in the comment; Better Auth's shared `no-trusted-ip` bucket can no longer answer before the app limiter |
| E-012 | `apps/web/src/modules/identity/limiter.ts:74-130` | `resolveClientIp` returns `{trusted, ip, source}`; `x-forwarded-for` used only when `TRUST_PROXY_HEADERS=1` |
| E-013 | `apps/web/src/modules/identity/limiter.ts:154-210, 264-360` | per-IP or global-backstop dimension plus per-email dimension; store outage returns `status: 503, reason: "store_unavailable"` |
| E-014 | `apps/web/src/kernel/errors.ts:147-154` | `RateLimitError` carries `retryAfterSeconds`, clamped to ≥ 1 |
| E-015 | `apps/web/src/app/api/_lib/respond.ts:73-78` | 429 response sets `retry-after` and keeps `requestId` in the body |
| E-016 | `apps/web/src/modules/identity/email.ts:131-135, 152-175` | missing credentials and SMTP failure both throw `EmailUnavailableError` (`UNAVAILABLE`, 503) with no credential/recipient/token in the log |
| E-017 | `apps/web/src/modules/identity/email.ts:196-238` | `EMAIL_TRANSPORT` selects `auto`/`smtp`/`capture`; capture logs `email_transport_capture_mode` once; `isEmailTransportReady` refuses email-only routes when SMTP is configured without credentials |
| E-018 | `apps/web/src/app/api/health/route.ts:14-45` | client acquired first, `client.release()` in `finally`, pool injectable for tests |
| E-019 | `apps/web/src/kernel/env.ts` | `BETTER_AUTH_TRUSTED_ORIGINS` parsed to ≤ 10 absolute http(s) origins with no `*` and no path/query/hash |

## C. Quality gate

| ID | Command | Trimmed result |
| --- | --- | --- |
| E-020 | `REQUIRE_DB=1 DATABASE_URL=... BETTER_AUTH_SECRET=... BETTER_AUTH_URL=... pnpm check` (Milestone A) | `gate: lint`, `gate: typecheck`, `gate: build`, `gate: test`, `gate: boundaries`; `Test Files  58 passed (58)`, `Tests  584 passed (584)`; `✔ no dependency violations found (176 modules, 333 dependencies cruised)`; exit 0 |
| E-021 | same command (Milestone B) | `Test Files  59 passed (59)`, `Tests  598 passed (598)`, all five steps green |
| E-022 | `git push` after Milestone B | `59bc30a..c821d5d wp8-backend-break-resilience -> wp8-backend-break-resilience` |

## D. Live drills

| ID | Command | Trimmed result |
| --- | --- | --- |
| E-004 | `node apps/web/tests/manual/red-team-drills.mjs` (first run) | `{"id":"SUMMARY","total":12,"passed":11,"failed":["D7-xss"]}` — the failure was an over-broad substring check on JSON; triaged in `docs/RED_TEAM.md` D7-xss |
| E-005 | `node apps/web/tests/manual/red-team-drills.mjs` (final run) | `{"id":"SUMMARY","total":17,"passed":17,"failed":[]}` |
| E-006 | `node apps/web/tests/manual/red-team-drills.mjs --cleanup` | `{"id":"CLEAN","rateLimitCountersDeleted":28,"authRateRowsDeleted":0,"usersDeleted":0,"remaining":{"users":0,"sessions":0,"accounts":0,"verifications":0,"posts":0,"publications":0,"audit_events":0,"rate_limit_counters":0,"rate_limits":0},"pass":true}` |
| E-007 | `node apps/web/tests/manual/db-count.mjs` after cleanup | `wp8drill users: 0` |
| E-008 | post-gate cleanup (the DB-enabled gate creates counter rows again) | `rateLimitCountersDeleted: 11`, all `remaining` values `0`, `pass: true` |

All drill rows (hypothesis, steps, expected, actual, severity, disposition) are
in `docs/RED_TEAM.md`. No external host was contacted.

## E. Mutation proofs

| ID | Command | Result |
| --- | --- | --- |
| E-030 | `git stash push -- apps/web/src/app/api/health/route.ts`, then `vitest run apps/web/tests/health.test.ts`, then `git stash pop` | `AssertionError: expected +0 to be 1`; `Tests  2 failed | 5 passed (7)` |
| E-031 | set `posts/policy.ts` to `public`, run `vitest run apps/web/tests/route-inventory.test.ts`, then `git checkout --` that file | `AssertionError: expected [...5 public routes] to deeply equal [...4]`; `Tests  1 failed | 8 passed (9)` |
| E-032 | baseline comparison: stash all work, run the three build/server-dependent suites | same 3 failures as with the work applied, proving they need a built app rather than being regressions |

## F. Honest self-score (0–3)

| Dimension | Score | Why not higher |
| --- | --- | --- |
| Security | 2 | BOLA/BFLA, origin, session replay and injection probes passed on a local server (D6, D12, D14, D7). But no external pentest, no live CSP enforcement on HTML (report-only by design), and the account-erasure HTTP path was not drilled live. |
| Data integrity | 2 | 598 automated tests on real Postgres, including compare-and-set drafts and BOLA, passed. No live 20-way race or restore-from-backup drill was run. |
| Reliability / fallbacks | 2 | Health client leak fixed with mutation proof; bounded email timeouts and 503 contracts pinned. The database remains a single point of failure and no live provider outage was simulated. |
| Abuse / rate limiting | 2 | Per-IP/per-identifier limits, uniform 429 shape and spoof resistance proved locally (D2, D3, E-013). Per-write limiting exists in code but is not wired; no live WAF or distributed-load test. |

**Three strongest reasons this score may be too generous**

1. The live drills used a local server and a local database with fixture rows
   verified directly in SQL. A deployed environment has a different proxy
   chain, so the "trusted IP" verdict for `x-real-ip` depends on a deployment
   flag (`TRUST_PROXY_HEADERS`) that has not been exercised in production.
2. The route guard matrix is a source-code assertion, not a runtime policy
   enforcement point. A handler that declares `authenticated` but forgets to
   call the guard would pass `policy.ts` checks only if the scanner also found
   no guard — but a future refactor to a new helper name would evade the
   current regex patterns.
3. The 598-test gate proves the tested paths, not the untested ones. Several
   rows in `docs/FAILURE_MODES.md` still say `Proved = no` for live provider
   events; those are exactly the failures most likely to hurt a free-tier T2
   deployment.

**Free-tier / single-region limits (accepted, not solved)**

- One Neon compute in one region, 100 CU-hours/month and 1 GB storage: quota
  exhaustion takes the whole application down; no cross-region failover.
- One Vercel Hobby project with one WAF rate-limit rule and a 300 s function
  cap; platform-level abuse protection is not under our control.
- Gmail ~500 messages/day and one app password: verification is a hard gate,
  so an SMTP outage stops sign-ups by design.
- One developer, 6-hour documented recovery window, no independent pentest.

## G. 15-minute manual check for Richard

1. `cd .worktrees/wp8-backend && pnpm check` with the four env vars above.
   Expect five green gate steps and `598 passed` (about 5 minutes).
2. Start a local server: `NODE_ENV=production EMAIL_TRANSPORT=capture ... npx next start -H 127.0.0.1 -p 3100`.
   `curl -i http://127.0.0.1:3100/api/health` → 200 `{"status":"ok"}`.
3. `node apps/web/tests/manual/red-team-drills.mjs` → summary
   `17 passed, 0 failed`. Then `node apps/web/tests/manual/red-team-drills.mjs --cleanup`
   → `remaining` all zero.
4. To see the old defects return, stash `apps/web/src/app/api/health/route.ts`
   and run `vitest run apps/web/tests/health.test.ts`: expect 2 failures.

## H. Pull request

PR: https://github.com/hiamrhex/Inkwellio/pull/36

`gh pr checks 36` (exit 0):

```
Check                 pass  1m43s  .../actions/runs/45999604514/job/140507570934
Check                 pass  2m6s   .../actions/runs/45999669065/job/140507792884
Lighthouse CI         pass  6s     .../actions/runs/45999604514/job/140508389991
Lighthouse CI         pass  5s     .../actions/runs/45999669065/job/140508794455
Vercel                pass  0      Deployment has completed
Vercel Preview Comments pass 0
```

`git diff --name-only origin/main..HEAD` listed 19 files: 8 under
`apps/web/src/{kernel,modules,app/api}`, 8 under `apps/web/tests/**`, 3 under
`docs/**`. Zero forbidden UI, dependency, `package.json` or lockfile changes.

## I. WP8 write-limits follow-up (branch `wp8-write-limits`)

**Unverified.** Local `next start` on `127.0.0.1:3101` and local Postgres on
55433 only. No deployed service was contacted.

| ID | Command / source | Trimmed result |
| --- | --- | --- |
| E-040 | `pnpm check` with the four env vars on the command line | lint, typecheck, build, `Test Files 61 passed (61)`, `Tests 611 passed (611)`, boundaries green; `✔ no dependency violations found (177 modules, 343 dependencies cruised)` |
| E-041 | `vitest run apps/web/tests/wp8-write-limits.test.ts` | `Test Files 1 passed`, `Tests 7 passed` — 40-save burst allowed, 121st draft save 429, 31st structural write 429, separate action buckets, store outage 503, route-level 429/503 before service |
| E-042 | remove the `enforceWriteLimit` line from `posts/[id]/draft/route.ts`, run the same test, restore | `Tests  2 failed | 5 passed (7)`: `expected 200 to be 429` and `expected 200 to be 503` |
| E-043 | `vitest run apps/web/tests/wp8-identity-body.test.ts` | `Tests 6 passed` — malformed JSON, array, primitive and `null` all rejected with `VALIDATION_ERROR` and fixed message |
| E-044 | replace `readIdentityJsonObject` with a bare `request.json()`, run the same test, restore | `Tests  5 failed | 1 passed (6)` |
| E-045 | `DRILL_BASE_URL=http://127.0.0.1:3101 node apps/web/tests/manual/red-team-drills.mjs` | `{"total":17,"passed":17,"failed":[]}`; D4: `A=429,429,429,429,429,429 B=200 {"token":null,"user":{...}}` |
| E-046 | `node apps/web/tests/manual/red-team-drills.mjs --cleanup` | `rateLimitCountersDeleted:33`, `usersDeleted:3`, all `remaining` values `0`, `pass:true` |
| E-047 | `node apps/web/tests/manual/db-count.mjs` after cleanup | `wp8drill users: 0` |
| E-048 | `git diff --name-only origin/main..HEAD` | checked before PR creation; must contain no UI, `package.json` or lockfile changes |
| E-049 | post-gate cleanup (DB-enabled tests recreate counters) | `rateLimitCountersDeleted:40`, all `remaining` values `0`, `pass:true` |

The Phase 2 contract note is `docs/handoffs/phase2-api-ready.md`; it records
that `/history` has neither a screen nor a revisions/trash API route on this
branch, so that contract remains `Unverified`.

## J. Vercel background-email lifecycle fix (same PR)

| ID | Command / source | Trimmed result |
| --- | --- | --- |
| E-050 | `apps/web/src/modules/identity/index.ts:356-366` | `trackIdentityBackgroundTask` attaches the redacting rejection handler, registers `after(() => tracked)`, and falls back to `void tracked` when no request scope exists; the Better Auth handler at line 208 calls it |
| E-051 | `vitest run apps/web/tests/wp8-background-tasks.test.ts` | `Tests 3 passed` — platform callback registered and awaited, rejection logged as `{error:"Error"}` with no token/address/password in the log, and no throw when `after` throws |
| E-052 | disable the `after(...)` registration in that helper, rerun, restore | `Tests 2 failed | 1 passed (3)` (`expected [] to have a length of 1 but got +0`) |
| E-053 | `pnpm check` after the fix | lint, typecheck, build, `Test Files 62 passed (62)`, `Tests 614 passed (614)`, boundaries green |
| E-054 | post-gate cleanup | `rateLimitCountersDeleted:94`, all `remaining` values `0`, `pass:true` |

## K. WP7 Wave B frontend completion (branch `wp7-wave-b`)

**Unverified.** Local `next start` on `127.0.0.1`, local PostgreSQL 18 on `55433`, and `EMAIL_TRANSPORT=capture` only. No deployed production host or live Gmail SMTP transport was contacted, and `/history` stays unimplemented per `docs/handoffs/phase2-api-ready.md` (no revisions/trash backend endpoint).

| ID | Command / source | Trimmed result |
| --- | --- | --- |
| E-060 | `REQUIRE_DB=1 DATABASE_URL=postgresql://postgres@localhost:55433/inkwellio BETTER_AUTH_SECRET=... BETTER_AUTH_URL=http://127.0.0.1:3102 pnpm check` | `lint`, `typecheck`, `build` (30 routes incl. `/dashboard`, `/studio/[postId]`, `/settings/privacy`), `Test Files 63 passed (63)`, `Tests 622 passed (622)`, boundaries clean (`✔ no dependency violations found (180 modules, 348 dependencies cruised)`) |
| E-061 | `node apps/web/tests/verify/phase2-cdp.mjs` (production `next start` + headless Chrome + local Postgres 18) | `SUMMARY: 0 FAILURES`: anonymous redirects (`/dashboard`, `/studio/[postId]`, `/settings/privacy`), sign-up -> verify -> `/dashboard`, live `@handle` URL preview, `/studio/[postId]` draft save/XSS-escape Preview/topics/slug, real `409 Conflict` (`Copy my text` + `Reload latest draft`), `429 Retry-After` cooldown & `503` non-JSON recovery (`Retry save`), Trash/Restore/Publish inside `/dashboard`, anonymous reader (`/@handle/slug`, `/topics/tactics`, `/search`), `/settings/privacy` JSON export & 2-step erasure, 1440px/390px `overflowPx: 0`, `CLS: 0`, `0` page errors, `0` third-party requests, `remainingQaUsers: 0` |
| E-062 | `apps/web/tests/wp7-wave-b.test.ts` + `apps/web/tests/db/wp8-concurrency-and-loaders.test.ts` | Layer 64 `Retry-After`/`413`/`503` formatting, `SiteShell` `workspaceNav` + non-placeholder footer, `/dashboard` live preview + `Publish`/`Unpublish`/Trash, `StudioEditor` shortcuts/`beforeunload`/`409` copy, `/settings/privacy` policy + `loadSettingsData` user isolation |
| E-063 | `git diff --name-only origin/main..HEAD` | frontend, test, and docs files only; zero modifications under `apps/web/src/{modules,kernel,app/api}/**`, `package.json`, or `pnpm-lock.yaml` |

## L. WP7 Wave B final frontend continuity pass (branch `wp7-wave-b`)

**Unverified.** Local `next start` on `127.0.0.1`, local PostgreSQL 18 on `55433`, and `EMAIL_TRANSPORT=capture` only. No deployed host or live SMTP was contacted. The two headless frame-budget samples in `landing-cdp.mjs` are environment-sensitive on this machine (see E-071) and are reported as measured, not as a claim about a hosted browser. `/history` remains unimplemented per `docs/handoffs/phase2-api-ready.md`.

| ID | Command / source | Trimmed result |
| --- | --- | --- |
| E-064 | `apps/web/src/app/layout.tsx:7-30` + `apps/web/src/app/globals.css:20-79` | `Geist`/`Geist_Mono` removed; `Plus_Jakarta_Sans` (400/500/600/700, `preload:true`), `Newsreader` (400/500/600 normal+italic, `preload:false`), `JetBrains_Mono` (400/500, `preload:false`) loaded with `display:"swap"`; `data-scroll-behavior="smooth"` + `suppressHydrationWarning` on `<html>`; `--font-editorial` now Newsreader directly |
| E-065 | `app/page.tsx` + `node apps/web/tests/verify/landing-cdp.mjs` (final run) | `SUMMARY: 2 FAILURES` (frame budgets only, see E-071); JS budget `15351 B` = `14.99 KiB` (limit 15360), runtime `2985 B` gz (limit 3072), mobile LCP median `1984ms`, desktop dark/light LCP `636/600ms`, CLS `0.0014/0.0005`, 0 console/page/request errors, 0 third-party, header motion toggles `0`, footer motion toggle `[93,44]`, 4 marketing anchors on `/` and 0 on the other 9 routes, overflow `<= 0` at 1440/390 |
| E-066 | `phase2-cdp.mjs` scroll regression + CDP | `/dashboard -> /` `{"clickResult":true,"landed":true,"y":0}`; `/topics -> /` `{"clickResult":true,"landed":true,"y":0}`; `/` header motion `0`, footer motion `1`, marketing anchors `4`; footer pause -> `data-motion=paused`, resume -> `data-motion=active` |
| E-067 | `node apps/web/tests/verify/phase2-cdp.mjs` (final run) | `SUMMARY: 0 FAILURES`: sign-up/verify/sign-in, 409/429/503 studio recovery, Trash/Restore/Publish, reader + topic + search, export + 2-step erasure (`remainingQaUserRows:0`), 24 screenshot checks with `overflowPx:0`, `0` header toggles, `0` marketing anchors off-home; `remainingQaUsers:0`, `remainingQaPubs:0`, `remainingCounters:0` |
| E-068 | `.logs/phase2-final-shots/` | 33 fresh PNGs: `home|topics|dashboard|studio|reader|settings` × `desktop|mobile` × `dark|light` plus the original flow shots |
| E-069 | `REQUIRE_DB=1 DATABASE_URL=postgresql://postgres@localhost:55433/inkwellio BETTER_AUTH_SECRET=... BETTER_AUTH_URL=http://localhost:3000 pnpm check` | lint + typecheck + build green, `Test Files 63 passed (63)`, `Tests 627 passed (627)`, boundaries `✔ no dependency violations found (181 modules, 351 dependencies cruised)` |
| E-070 | `git diff --name-only origin/main..HEAD` after the final pass | 18 committed files, all frontend/tests/docs; zero `apps/web/src/{modules,kernel,app/api}/**`, `package.json`, `pnpm-lock.yaml`, `pr-body.md`, or `.env.local` |
| E-071 | landing frame-budget samples (5 CDP runs) | desktop `medDesk 16.8-33.3ms`, `p95Desk 34.7-50.1ms`, `p95DeskJs 0.3-0.7ms`; mobile `p95Mob 41.8-133.2ms`, `p95MobJs 0.1-0.3ms`. JS time stays under the 4ms/20ms budgets; rAF intervals vary with local headless/software rendering. Last CDP run: `Desktop frame budget` + `4x CPU mobile scroll frame` failed; every functional, budget, layout, shell, and error assertion passed in that run. |
| E-072 | `apps/web/src/components/site-shell.tsx` + `apps/web/public/scripts/landing-runtime.js` | `<MotionToggle />` removed from header; single footer button with identical SSR/first-client `aria-label`/`title` and `suppressHydrationWarning`; runtime `syncM` only mutates attributes after load, theme/motion bootstraps remain pre-paint; `inkwellio.example` removed from all app source |
| E-073 | `apps/web/src/components/workspace-shell.tsx`, `topics/page.tsx`, `studio-editor.tsx`, `dashboard-client.tsx` | 248px sticky sidebar + max-w-5xl canvas; mobile 60px top bar with Escape-dismissible drawer; topics 2-column card grid with `<=4px` hover lift; studio prose 68ch + 320px inspector, `Story` label, `17px/1.7` textarea, warning only above 80% byte cap; dashboard 3 real count cards + All tab + title search + `Copy link`/`Copied` |

## M. WP9 Step 1 - app core backend (branch `wp9-app-core`)

**Unverified.** Local PostgreSQL 18 on `127.0.0.1:55433` and local
`vitest`/`next build` only. No deployed host, no live SMTP transport, and no
automated content moderation was contacted or built (moderation is deferred).
The local QA cluster was rebuilt from `initdb` after a corrupted data directory
(`global/6100` missing) made the first gate run fail at global setup; all three
migrations were then applied fresh with `drizzle-kit migrate` (`exit 0`).

| ID | Command / source | Trimmed result |
| --- | --- | --- |
| E-080 | `apps/web/src/modules/identity/password-policy.ts` | `PASSWORD_MIN_LENGTH = 10`, `PASSWORD_MAX_LENGTH = 128`; 220+ term denylist, leet deobfuscation, sequence and keyboard-walk detection (>=70% of the string), repetition detection, and email-local-part/`inkwellio` context checks; no composition rule, so spaces and passphrases pass |
| E-081 | `vitest run apps/web/tests/password-policy.test.ts` | `Tests 4 passed`; weak, sequential, repeated and contextual passwords rejected, input never mutated, and the mutation proof fails a length-only validator on every weak candidate |
| E-082 | `vitest run apps/web/tests/db/wp9-password-policy.test.ts` | `Tests 5 passed`; `POST /api/auth/sign-up/email` returns `400 VALIDATION_ERROR` for `1234567890`, `qwertyuiop`, `password123`, `aaaaaaaaaa` and an email-derived password |
| E-083 | `apps/web/drizzle/0002_silky_hedge_knight.sql` + `drizzle-kit migrate` | `migrations applied successfully` (`exit 0`) on a fresh database; `posts.visibility`, `publications.default_visibility`, `publication_follows`, `reader_preferences`, `post_comments` created; `vitest run apps/web/tests/db/postgres.test.ts` -> `Tests 20 passed`, including the exact 18-table list |
| E-084 | `vitest run apps/web/tests/db/wp9-app-core.test.ts` | `Tests 5 passed`: follow is idempotent and 20 parallel calls leave one row; self-follow rejected; `followers_only` matrix gives the body to author and follower only and a <=240-char excerpt plus `locked`/`accessReason` to everyone else; comments gated by visibility and deletable only by author or publication owner; `for_you` falls back to latest instead of an empty page; drafts and deleted posts never appear; erasure leaves `0/0/0` follow/preference/comment rows |
| E-085 | `REQUIRE_DB=1 DATABASE_URL=postgresql://postgres@localhost:55433/inkwellio BETTER_AUTH_SECRET=... BETTER_AUTH_URL=http://localhost:3000 pnpm check` | lint, typecheck and production build green; `Test Files 66 passed (66)`, `Tests 641 passed (641)`; `no dependency violations found (197 modules, 392 dependencies cruised)` |
| E-086 | `pnpm exec tsx apps/web/scripts/seed-editorial.ts` (twice) then `--clean` | run 1 `4 publications, 10 articles, 10 new posts, 10 new comments`; run 2 `0 new posts, 0 new comments`; published bodies measure `282-339` words; `2` posts are `followers_only`; `--clean` removed the 4 seeded accounts and left `0` seed rows |
| E-087 | post-gate cleanup on the local QA cluster | dropped 13 `wp3a_test_*` schemas left by the pre-existing DB suites and deleted 3 users created by the pre-existing `identity-schema.test.ts`/`sign-up.test.ts`; `users=0`, then the seed re-applied to `4 publications / 10 posts / 10 comments / 2 followers_only` |

## N. WP9 Step 2 - unified app UI (branch `wp9-app-ui`)

**Unverified.** Local PostgreSQL 18 on `127.0.0.1:55433`, local `next start`,
and headless Chrome over CDP only. No deployed host, no live SMTP, no real
third-party screen reader. The `followers_only` unlock is proven per reader in
the DB suite and over CDP; the full matrix (anonymous, non-follower, follower,
author) is enforced in `apps/web/tests/db/wp9-app-core.test.ts` (E-084).

| ID | Command / source | Trimmed result |
| --- | --- | --- |
| E-090 | `apps/web/src/app/layout.tsx` + `globals.css` | `--font-display` = Instrument Serif (400, normal+italic), `--font-serif` = Newsreader, `--font-sans` = IBM Plex Sans (400/500/600), `--font-mono` = IBM Plex Mono (400/500); Plus Jakarta Sans removed; CDP computed families on `/feed` were `"Instrument Serif"`, `Newsreader`, `"IBM Plex Sans"`, `"IBM Plex Mono"` |
| E-091 | `apps/web/src/proxy.ts` + `apps/web/tests/wp9-app-ui.test.ts` | signed-in `/` and `/sign-in`/`/sign-up` return `307` to `/feed`; guest `/` returns `200`; prefetch (`next-router-prefetch`) skipped; matcher limited to `["/", "/sign-in", "/sign-up"]`; `hasSessionCookie` matches `__Secure-__Host-.session_token` (observed Set-Cookie) |
| E-092 | `apps/web/tests/wp9-app-ui.test.ts` | `Tests 18 passed`: proxy redirects, followers_only cache split, feed tabs/topic pills/lock gate/comment count, own-publication Follow hidden, comments escaped (`&lt;script&gt;`) with `maxLength="2000"`, guest sign-in prompt, and the exact password message |
| E-093 | `apps/web/src/modules/site/reader-reads.ts` | public post -> cached entry; `followers_only` + signed-in reader -> live `loadPublicPost(..., { actorId })` (uncached), author/follower gets the body, everyone else the <=240-char excerpt + gate; never writes a private body into the shared `"use cache"` entry |
| E-094 | headless Chrome CDP on `next start` (port 3000, `BETTER_AUTH_URL` must match the port or sign-in returns `403 Invalid origin`), 1440 + 390, dark + light, fresh profile per run | `30/30` checks passed: `/feed` Home in Instrument Serif, 3 tabs, 14 topic pills, 10 cards, 0 marketing links, 0 overflow at 1440 and 390, mobile 60px top bar, drawer opens and Escape closes it, light theme `rgb(241, 243, 245)`, `/p/[handle]` header in Instrument Serif with a Follow control, locked post shows the gate and hides the body (`bodyLen=0`), clicking Follow then refreshing unlocks the full body (`{gate:false,full:true}`), comment posts and deletes, `/settings/privacy` Reading feed section renders. Two earlier red runs were harness faults, not product faults: the gate run had wiped the seed data (empty feed / 404 publication), and a reused Chrome profile carried `data-theme=light` into the "dark" assertion |
| E-095 | CDP console capture + server log | `0` console errors, `0` hydration/page exceptions, `0` `unstable value new Date()` diagnostics, `0` `"level":"error"` lines across every navigation after adding `await connection()` to `resolveStudioSession`/`resolveStudioActor` (`apps/web/src/components/studio/server-data.ts`); the per-reader/auth subtrees now stop partial prerendering before the session lookup evaluates request-time values, so the earlier diagnostic no longer fires |
| E-096 | `REQUIRE_DB=1 DATABASE_URL=... BETTER_AUTH_SECRET=... BETTER_AUTH_URL=... pnpm check` | lint 0 errors/0 warnings, typecheck green, production build `Compiled successfully`, `Test Files 67 passed (67)`, `Tests 659 passed (659)`, `no dependency violations found (207 modules, 420 dependencies cruised)` |
| E-097 | post-gate cleanup on the local QA cluster | the DB suites truncate the app tables, so each gate run wipes the seed; after the final gate run the recreated `qa-reader@inkwellio.local` QA user was deleted (cascades follows/comments) and the seed re-applied to `4 publications / 10 posts / 10 comments`; publications are `academy-ledger, full-time-notes, half-space, terrace-archives` |

## O. WP9 Step 3 - Ghost-style dashboard & full-bleed studio (branch `wp9-studio-ghost`)

**Unverified.** Local PostgreSQL 18 on `127.0.0.1:55433`, local `next start` on `127.0.0.1:3000`, and headless Chrome over CDP only. No deployed host or live SMTP was contacted.

| ID | Command / source | Trimmed result |
| --- | --- | --- |
| E-098 | `apps/web/src/components/studio/dashboard-client.tsx` + `apps/web/src/app/dashboard/page.tsx` + `apps/web/src/components/studio/server-data.ts` | Ghost-style flat hairline Posts list inside `WorkspaceShell` (`activeFilter` synced with `?filter=`, default `all`); 0 `.workspace-metrics` KPI cards, 0 duplicate header `New post` CTA (`Create your first post` only on empty list); `All` count/filter = `Drafts + Published` excluding `Trash`; `Followers only` / `Public` badge and row actions (`Edit`, `Publish`, `Unpublish`, `Copy link` -> `/p/[handle]/[slug]`, `View`, `Move to trash`, `Restore`) |
| E-099 | `apps/web/src/app/studio/[postId]/page.tsx` + `apps/web/src/components/studio/studio-editor.tsx` + `apps/web/src/app/globals.css` | Full-bleed distraction-free studio (240px `WorkspaceShell` sidebar omitted — Ghost `hideAdminSidebar` pattern), 56px `.studio-topbar`, centered `68ch` borderless `Instrument Serif` title + `Newsreader` story sheet (byte-limit warning only >80%), slide-over `Post settings` drawer (`data-open="false"` by default, `Escape`-dismissible, focus-returning) with `Public` / `Followers only` radio (`PUT /api/posts/[id]/draft`), URL slug (`POST /api/posts/[id]/slug`), Football topics (`PUT /api/posts/[id]/topics`), and `Move to trash` |
| E-100 | `apps/web/src/modules/posts/service/social.ts` | Fixed Postgres `22P02` (`string_to_uuid: ""`) in `getPublicationReaderView` and `getFeed` when `actorId === null` (`${actorId ?? ""}` replaced with `sql\`false\`` when `actorId` is null), unblocking anonymous guest views of `followers_only` posts |
| E-101 | headless Chrome CDP on `next start` (`127.0.0.1:3000`), `1440x900` + `390x844`, Dark (`#000000`) + Light (`#f1f3f5`) | `31/31` assertions passed, `0` failures: empty `/dashboard` (0 KPI boxes, `Create your first post`, 0 overflow) -> sidebar `New post` -> `/studio/[postId]` (no visible `.workspace-sidebar`, `.studio-shell`, drawer closed by default, opens on click, closes on `Escape`) -> set `Followers only` + topic + Publish -> `/dashboard` (0 duplicate New CTA, `All (1)`, `Followers only` badge, `rgb(0, 0, 0)` dark & `rgb(241, 243, 245)` light, 0 overflow at 1440px/390px) -> guest `/p/qa-pitch-desk/post` locked (`.editorial-reading` absent, gate visible) -> reader Follow + refresh unlocks full body -> `/feed` shows post (`overflow <= 0`), `0` Chrome console errors, `0` server `"level":"error"` lines |
| E-102 | `REQUIRE_DB=1 DATABASE_URL=postgresql://postgres@localhost:55433/inkwellio BETTER_AUTH_SECRET=... BETTER_AUTH_URL=http://localhost:3000 pnpm check` | lint (`0` errors/warnings), typecheck, production build (`35` static/partial-prerendered routes), `Test Files 67 passed (67)`, `Tests 659 passed (659)`, boundaries (`no dependency violations found`) |
| E-103 | post-gate cleanup & editorial re-seed | QA users (`qa-writer@inkwellio.local`, `qa-reader@inkwellio.local`) deleted from Postgres; `seed-editorial.ts` re-applied (`4 publications, 10 articles`) |

## P. WP9 main-app frontend - Phase 2a-2d (branch `wp9-main-frontend`)

**Unverified.** Local PostgreSQL 18 on `127.0.0.1:55433`, `next start` on
`127.0.0.1:3000`, and headless Chrome over CDP only (1440x900 and 390x844, dark
and light). No deployed host, no live Neon, no SMTP, no real screen reader.
Host `dion` (Windows 11 26300), Node 24.12.0, 2026-12-03. Branch base `6d680ba`;
nothing was pushed.

| ID | Command / source | Trimmed result |
| --- | --- | --- |
| E-104 | `pnpm exec tsx -e "hasSessionCookie(...)"` (host `dion`, 2026-12-03) | Correction to E-091: the claim that `hasSessionCookie` matches `__Secure-__Host-.session_token` was false. Direct check: `__Secure-__Host-.session_token -> false`, `__Host-session_token -> true`, `session_token -> true`, `__Secure-__Host-.session_token.0 -> false` |
| E-105 | `apps/web/src/proxy.ts` + `vitest run apps/web/tests/wp9-app-ui.test.ts` (host `dion`, 2026-12-03) | `isSessionCookieName` now matches `...session_token` and `...session_token.<n>` chunks, and rejects `session_data`, `dont_remember`, `not_session_token`, `session_token_extra`; the real name redirects `/`, `/sign-in` and `/sign-up` to `/feed` |
| E-106 | same file + mutation (host `dion`, 2026-12-03) | Stale cookie terminates: plain `/sign-in` -> `307 /feed`, then `/sign-in?next=%2Ffeed` -> `200`. Setting `arrivedFromGuard` to `false` fails the loop test (`expected 307 to be 200`). A source guard requires every `/sign-in` redirect to carry `next=`; deleting it from `feed/page.tsx` failed the guard as designed. The 30 s bounce cookie from the first draft was removed because it suppressed the legitimate signed-in `/sign-in` -> `/feed` redirect |
| E-107 | `apps/web/src/components/feed/feed-view.tsx` + test | `For you` renders "Your feed is quiet" + "Tune feed"; `Latest` renders "No posts yet" + "Browse topics"; `Following` keeps "Nothing here yet"; the test renders all three tabs with zero posts |
| E-108 | class audit of the Step 3 components against `globals.css` (host `dion`, 2026-12-03) | 57 of 105 class tokens had no rule at all: `follow-*`, `post-gate*`, `post-lock-*` and `comment*` were rendering with native button/textarea defaults. Added a token-based block (44px pill follow button, `#0a0b0e` gate card at 16px radius, 68ch comment body, `#0a0b0e` composer, mono meta) and a guard that every rendered class in the four reading-surface files has a rule; renaming `.comment-body` failed the guard as designed |
| E-109 | `apps/web/src/app/globals.css` + test (host `dion`, 2026-12-03) | `.workspace-filter-link` 32->44px, `.feed-topic-pill` 36->44px, `.feed-follow` 32->44px; the guard fails when `.comment-submit` is set to 40px |
| E-110 | `REQUIRE_DB=1 DATABASE_URL=postgresql://postgres@localhost:55433/inkwellio BETTER_AUTH_SECRET=... BETTER_AUTH_URL=http://localhost:3000 pnpm check` (host `dion`, 2026-12-03) | lint 0 errors/0 warnings, typecheck green, production build 35/35 routes with `Proxy (Middleware)`, `Test Files 67 passed (67)`, `Tests 667 passed (667)`, boundaries `no dependency violations found (207 modules, 418 dependencies cruised)` |
| E-111 | headless Chrome CDP on `next start` (`127.0.0.1:3000`), `1440x900` + `390x844`, dark + light (host `dion`, 2026-12-03) | `57/58` checks passed, `0` console errors, `0` page exceptions, `0` `"level":"error"` server lines. Passing: guest `/` dark `rgb(0, 0, 0)` and 0 overflow; stale `session_token` and stale real-name cookie both settle on `/sign-in` with the form and stop cycling; QA sign-in `200`; `/feed` 3 tabs, 14 pills, 10 cards, 0 marketing links, 44px nav, Following empty state; `Tactics` filter 3 cards at 44px; signed-in `/` and `/sign-in` both land on `/feed`; `/p/half-space` Instrument Serif header, 44px follow pill; locked post hides the body (`len=0`), gate card `rgb(10, 11, 14)`/16px, Follow unlocks (`gate:false,full:true`); composer `rgb(10, 11, 14)`/12px with a 44px submit; comment posts and deletes; `/settings/privacy` Reading feed; dashboard empty state with a single New post CTA; studio has no visible sidebar, drawer closed -> open -> Escape; light theme `rgb(241, 243, 245)` with 0 overflow. One expected failure: the landing `h1.hero-headline` computes `"IBM Plex Sans"`, not Instrument Serif (lawbook deviation, left unchanged pending approval) |
| E-112 | post-gate reseed (host `dion`, 2026-12-03) | `seed-editorial.ts` re-applied (`4 publications, 10 articles, 10 new posts, 10 new comments`); the QA fixture (`qa-reader@inkwellio.local`, publication `qa-pitch-desk`) recreates a clean desk per run and deletes its own posts before each CDP pass |

## Q. WP9 Phase 2e - hero display font + live Neon migration state (branch `wp9-main-frontend`)

**Unverified.** Local PostgreSQL 18 on `127.0.0.1:55433`, `next start` on
`127.0.0.1:3000`, headless Chrome over CDP (1440x900 and 390x844, dark and
light) only. No deployed host, no SMTP, no real device, no screen reader, no
contrast audit. Live Neon was read under `BEGIN READ ONLY` and rolled back; no
DDL, no writes. Host `dion` (Windows 11 26300), Node 24.12.0, 2026-12-04.
Base `6d680ba`; branch head before this pass `9a57723`; nothing pushed.

| ID | Command / source | Trimmed result |
| --- | --- | --- |
| E-113 | `apps/web/src/app/globals.css` `.hero-headline` + `REQUIRE_DB=1 DATABASE_URL=postgresql://postgres@localhost:55433/inkwellio BETTER_AUTH_SECRET=... BETTER_AUTH_URL=http://localhost:3000 pnpm check` (host `dion`, 2026-12-04) | Added `font-family: var(--font-display);` as the first declaration of `.hero-headline`; every other property unchanged. Gate: lint 0 errors/0 warnings, typecheck green, production build 35/35 routes with `Proxy (Middleware)`, `Test Files 67 passed (67)`, `Tests 667 passed (667)`, boundaries `no dependency violations found (207 modules, 418 dependencies cruised)`, exit 0 |
| E-114 | headless Chrome CDP, 58-check suite, `1440x900` + `390x844`, dark + light (host `dion`, 2026-12-04) | `58/58` checks passed (was 57/58 at E-111). The previous failure is now `PASS guest / display font - "Instrument Serif", ...`. Also passing: guest `/` dark `rgb(0, 0, 0)`; stale plain and real-name cookies settle on `/sign-in` without cycling; QA sign-in 200; `/feed` Instrument Serif title, IBM Plex Sans body, IBM Plex Mono handle, 3 tabs, 14 pills, 10 cards, 44px nav; Following empty; `Tactics` filter 3 cards at 44px; signed-in `/` and `/sign-in` land on `/feed`; locked post gate `rgb(10, 11, 14)`/16px hides body and Follow unlocks to Newsreader; comment composer `rgb(10, 11, 14)`/12px with 44px submit, post then delete; `/settings/privacy`, dashboard, studio drawer open/Escape; light `rgb(241, 243, 245)`; 0 overflow, 0 console errors, 0 page exceptions, 0 `"level":"error"` server lines. Reseed after gate: `4 publications, 10 articles, 10 new posts, 10 new comments` |
| E-115 | read-only live Neon query under `BEGIN READ ONLY` -> `ROLLBACK` (host `dion`, 2026-12-04) | `drizzle.__drizzle_migrations` has 2 rows: `id=1 created_at=1795077710377 hash_prefix=d71828ece80b`, `id=2 created_at=1795420068382 hash_prefix=9051ce460992`. Journal `when` maps them to `0000_mature_lilandra` and `0001_silent_zuras`; `0002_silky_hedge_knight` (`when=1795875307119`) is not present. `posts.visibility` and `publications.default_visibility` absent; `publication_follows`, `reader_preferences`, `post_comments` absent. Safe metadata only: `db=neondb`, `usr=neondb_owner`, `server_version=18.7`, `neon_ext=false`. No DDL or mutation executed, no connection string printed. Note: live `id=1` hash does not equal the current local `0000_mature_lilandra.sql` sha256 (`974ba9c85ffa`), while `id=2` exactly equals local `0001_silent_zuras.sql` (`9051ce460992`); baseline `0000` content has drifted from what the live DB applied |

## R. PART A merge/push + PART B rate-limit gaps (main, 2026-12-04)

**Unverified.** Local PostgreSQL 18 on `127.0.0.1:55433`, `pnpm check` on host
`dion`, and GitHub Actions only. Live Neon was not written to. PART A is
pushed and CI-green on `main`; PART B is committed locally and not pushed.

| ID | Command / source | Trimmed result |
| --- | --- | --- |
| E-116 | `git merge wp9-main-frontend` on `main` (host `dion`, 2026-12-04) | Clean fast-forward `6d680ba..ceb4f25`, 5 files changed, `603 insertions(+), 32 deletions(-)`, no conflicts |
| E-117 | first `REQUIRE_DB=1 DATABASE_URL=... pnpm check` after the merge | Failed only because a Vitest worker timed out starting `apps/web/tests/smoke-live.test.ts`; every file that ran passed (`66/66` files, `660/660` tests). Re-ran instead of changing config |
| E-118 | second full gate on `main` | `Test Files 67 passed (67)`, `Tests 667 passed (667)`, boundaries `no dependency violations found (207 modules, 418 dependencies cruised)`, exit 0 |
| E-119 | first `git push origin main` | Rejected by `.githooks/pre-push`: the hook ran without `DATABASE_URL`, the two DB-only suites skipped every test, and the per-file reporter fails on zero-pass DB files. Nothing was pushed; no bypass used |
| E-120 | retried push with the same local-DB env as the green gate | Pre-push `pnpm check` passed `67/67` files, `667/667` tests; `ec4eddc..ceb4f25  main -> main`, exit 0. `git rev-parse origin/main` = `main` = `ceb4f253b356b2e4989c7b5f98c044ed77292e1e` |
| E-121 | GitHub Actions on the `main` push, 2026-12-04T11:32:46Z | CI run `47326173177` `completed success` (2m7s); Live endpoint smoke run `47326173291` `completed success` (1m16s) |
| E-122 | read-only limiter + route inventory under `apps/web/src/app/api/` | Existing limits: `rateLimitAuth` 5/600 s per IP + per identifier for `sign-in/email`, `sign-up/email`, `forget-password`, `request-password-reset`, `email-otp`/`send-verification-email`; `account_erasure_request` 5/600 s; `account_export` 1/3600 s. Writes via `enforceWriteLimit`/`rateLimitWrite` per user: comments POST/DELETE and follow/unfollow and draft autosave 120/min; structural 30/min for post create, publish/unpublish/delete/restore/slug/topics and publication create/update. Unlimited by design (reads/health): `GET /api/feed`, `/api/feed/preferences`, `/api/health`, `/api/me/following`, `/api/posts/[id]`, `/api/posts/[id]/comments`, `/api/posts/[id]/draft`, `/api/publications`, `/api/publications/[id]`, `/api/search`, `/api/topics`, plus auth GETs other than verify-email |
| E-123 | `apps/web/tests/wp9-rate-limit-gaps.test.ts` + `apps/web/src/modules/identity/index.ts` (`handleAuthGet`, `emailFromVerificationToken`) | New `GET /api/auth/verify-email` guard: 5/600 s per IP and per token-email via `rateLimitAuth`. Red proof before implementation: `expected 401 to be 429`; after: `2/2` green |
| E-124 | `apps/web/tests/db/wp8-security-break.test.ts` layers 32/32b + `handleErasureConfirmPost` | New guard on `POST /api/account/erasure/confirm` and `DELETE /api/account`: 5/600 s per IP and per session email. Red proof before implementation: Layer 32 `expected 403 to be 429`; after: `7/7` green, with per-IP and per-account (rotating IP) proven separately |
| E-125 | final full gate for PART B (run 2) | Run 1 failed only on an existing `apps/web/tests/auth-route.test.ts` sign-in burst timing out at 191 s under 68 parallel workers; the same test passes standalone (3/3, ~1.2 s), so it was treated as DB-contention flake and the gate re-run. Run 2: `Test Files 68 passed (68)`, `Tests 671 passed (671)`, boundaries `no dependency violations found (207 modules, 418 dependencies cruised)`, exit 0 |

## S. `/feed` pre-0002 diagnosis (local reproduction, 2026-12-04)

**Unverified for live Neon.** Local PostgreSQL 18 on `127.0.0.1:55433` and
`next dev` on `127.0.0.1:3100` only. The scratch database was dropped after
the proof; live Neon and production were untouched.

| ID | Command / source | Trimmed result |
| --- | --- | --- |
| E-126 | `apps/web/src/app/feed/page.tsx` catch + `apps/web/src/modules/search/service.ts` `withPublicDbTimeout` | The fallback `"Your feed is temporarily unavailable"` is rendered after a bare `catch { loaded = null; }` with no log; `withPublicDbTimeout` only races a timeout (`try/finally`, no `catch`/log). The shipped code discards the exception |
| E-127 | scratch DB `inkwellio_pre0002` created from `apps/web/drizzle/0000_mature_lilandra.sql` + `0001_silent_zuras.sql` only | 15 public tables; `reader_preferences`, `publication_follows`, `post_comments` absent; `posts.visibility` absent. Signed-in `GET /feed` on `next dev` returned HTTP 200 with the fallback message |
| E-128 | temporary `console.error` in the `/feed` catch (reverted immediately) | `Error: Failed query: select topic_slugs, default_tab from reader_preferences where user_id = $1`, `[cause]: error: relation "reader_preferences" does not exist`, `code: '42P01'`, `severity: 'ERROR'`, at `src/modules/posts/service/social.ts:236` via `src/app/feed/page.tsx:57`. Failure returned in 693 ms against the 15 s read budget, so it is not a timeout; `get-session` returned the real user, so it is not auth. Exactly the missing-0002 schema, not a merge logic bug |
| E-129 | applied `apps/web/drizzle/0002_silky_hedge_knight.sql` to `inkwellio_pre0002` only, then signed-in `GET /feed` | Apply exit 0; `reader_preferences`, `publication_follows`, `post_comments` and `posts.visibility` present. `/feed` HTTP 200 with no fallback: `feed-title`, `For you`, `Latest` present. Recovery confirms 0002 is the missing piece. Scratch DB dropped afterwards; live Neon untouched |
