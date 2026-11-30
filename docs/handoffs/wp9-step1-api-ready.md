# WP9 Step 1 — API handoff for Step 2 (Ghost + Substack rebuild)

All routes are in `apps/web/src/app/api`. Every authenticated route calls
`resolveActor`/`requireUser` and `enforceWriteLimit` where it writes. Error
bodies use the kernel envelope `{ code, message, requestId }`.

## Password policy

- Shared pure validator: `apps/web/src/modules/identity/password-policy.ts`
  (`validatePassword`, `PASSWORD_MIN_LENGTH = 10`, `PASSWORD_MAX_LENGTH = 128`).
- Wired into `handleAuthPost` for `POST /api/auth/sign-up/email` and
  `POST /api/auth/reset-password`. A rejected password returns
  **400 `VALIDATION_ERROR`** with a plain-language reason. No composition rule:
  passphrases with spaces are accepted.

## New tables (migration `0002_silky_hedge_knight.sql`)

| Table | Key points |
| --- | --- |
| `posts.visibility` | `public` (default) / `followers_only`, CHECK constrained. Drafts and deleted posts remain author-only regardless. |
| `publications.default_visibility` | Default for new posts; CHECK constrained. |
| `publication_follows` | `(follower_user_id, publication_id)` UNIQUE; FK cascades both ways; indexes on both columns. |
| `reader_preferences` | `user_id` PK/FK cascade; `topic_slugs text[]` validated against `topics`; `default_tab` in `for_you|following|latest`. |
| `post_comments` | UUID PK; FKs cascade; `body` CHECK `1..2000` chars; hard delete (no tombstone). |

## Endpoints

| Method + path | Auth | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `POST /api/publications/:handle/follow` | user | — | `200 { following:true, followerCount:number }` | 401, 400 self-follow, 404, 429 |
| `DELETE /api/publications/:handle/follow` | user | — | `200 { following:false, followerCount:number }` | 401, 404, 429 |
| `GET /api/me/following?limit=&cursor=` | user | — | `200 { publications:[{id,name,slug,followerCount}], nextCursor }` | 401 |
| `GET /api/feed/preferences` | user | — | `200 { topicSlugs:string[], defaultTab }` | 401 |
| `PATCH /api/feed/preferences` | user | `{ topicSlugs?:string[], defaultTab?:FeedTab }` | `200 { topicSlugs, defaultTab }` | 400, 401, 429 |
| `GET /api/feed?tab=for_you\|following\|latest&topic=&limit=&cursor=` | public (`following` needs a session) | — | `200 { posts:[FeedPost], nextCursor }` | 400 invalid tab/cursor, 401 `following` without a session |
| `GET /api/posts/:id/comments` | public | — | `200 { comments:[Comment] }` | 403 followers gate, 404 draft/deleted |
| `POST /api/posts/:id/comments` | user | `{ body:string }` | `201 { comment }` | 400, 401, 403, 404, 429 |
| `DELETE /api/posts/:id/comments/:commentId` | user (author or publication owner) | — | `200 { deleted:true }` | 401, 403, 404, 429 |
| `PATCH /api/publications/me` | user (owner) | `{ defaultVisibility:"public"\|"followers_only" }` | `200 { defaultVisibility }` | 400, 401, 404, 429 |
| `PUT /api/posts/:id/draft` | user (owner) | existing body + optional `visibility` | `200` draft result | 400, 401, 409, 429 |

`FeedPost` shape:
`{ id, title, slug, excerpt, publishedAt, visibility, locked, accessReason, topics:[{slug,name}], commentCount, publication:{id,name,slug,isFollowing,followerCount} }`.
`limit` is capped at 50. `cursor` is base64url JSON `{publishedAt,postId}`.
`for_you` is a preference, not a filter: when the reader's saved topics (or the
`topic` query param) match no published post, the first page falls back to the
latest feed so the tab is never empty.

The follow routes live in the `api/publications/[id]/follow` folder (Next.js
requires one dynamic segment name per level), but the value is the publication
**handle**: `POST /api/publications/half-space/follow`.

## `followers_only` lock contract

For a published post with `visibility = "followers_only"`:

- Full `bodyMarkdown` is returned only to the author or a user with a row in
  `publication_follows` for that publication.
- Everyone else receives metadata + a plain-text `excerpt` (<= 240 chars),
  `locked: true` and `accessReason: "followers_only"`. Never the full body.
- Drafts and trashed posts are `404` for anyone but the author in every read
  path, including comments.
- `loadPublishedPostForReader(executor, postId, actorId)` in `modules/posts` is
  the single shared enforcement point; `loadPublicPost` calls it with the
  optional `actorId` and blanks the body for locked readers.
- `GET /api/feed` returns the same lock fields per item; `following` tab
  includes followed publications' `followers_only` posts.

## Comments

Plain text only; the renderer must escape it. Delete is allowed only for the
comment author or the post's publication owner. Hard delete means removed
comments leave no row and cannot be restored.

## Privacy

`exportUserAccountData` includes `readerPreferences`, `publicationFollows` and
`postComments`. Erasure counts them before deleting the user; the FK cascades
remove the rows, leaving zero orphans.

## Seed command

```
DATABASE_URL='postgresql://postgres@localhost:55433/inkwellio' \
  pnpm exec tsx apps/web/scripts/seed-editorial.ts
DATABASE_URL='postgresql://postgres@localhost:55433/inkwellio' \
  pnpm exec tsx apps/web/scripts/seed-editorial.ts --clean
```

4 publications, 10 realistic articles (282–339 words), 2 `followers_only`
posts, 10 comments. Re-running without `--clean` creates zero duplicates.

## Step 2 follow-up

The cached `/@handle/slug` page loader does not yet thread a signed-in reader
id into `loadPublicPost`; until it does, a signed-in follower sees the locked
preview on that page. The API and shared service already support the unlock.
