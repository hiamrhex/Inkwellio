# Design Principles: Inkwellio

Inkwellio is a calm place to write and read football. The design is judged by the reader and the writer, not by visual effects. Every interface decision follows these seven principles:

## 1. Clear in five seconds
A visitor should understand within five seconds what Inkwellio is, who it is for, and what to click next. Headings use plain everyday words, actions carry unambiguous labels, and navigation uses a single sticky top bar without competing pills or insider jargon.

## 2. Typography first
Interface controls and chrome use **Geist** (`--font-geist-sans`) and **Geist Mono** (`--font-geist-mono`); long-form reading uses **Newsreader** serif (`--font-newsreader`). Desktop reading measures hold between `62ch` and `68ch` (`65ch` default), with desktop body prose at `17px–18px` (`1.0625rem` default, `1.1875rem` in the reading sample) and mobile body at `>= 16px`.

## 3. Speed is design
Nothing jumps or lags on a mid-range phone. Cumulative Layout Shift stays under `0.1` (`0.0006`–`0.0008` desktop, `0.0022` mobile measured on `/`), first-party landing JavaScript stays within its `<= 15 KiB` gzipped budget (`14.99 KiB` / `15,349 B` measured; `/scripts/landing-runtime.js` `3,037 B <= 3,072 B`), active pointer and smooth-scroll handlers stay within real-time frame budgets (`16.7 ms` median / `16.8 ms` p95 desktop pointer sweep with `0.2 ms` JS; `33.4 ms` p95 / `0.3 ms` JS on `4x` CPU throttled mobile smooth scroll), five-run median LCP measures `404 ms` desktop dark, `372 ms` desktop light, and `2,100 ms` on `4x` CPU / `1.6 Mbps` throttled mobile, pointer `requestAnimationFrame` loops settle to `0` calls after `1.2 s` of idle, and canvases plus toggles honour `Pause motion` and `prefers-reduced-motion: reduce`.

## 4. Restraint and consistency
Inkwellio follows a `60 / 35 / 5` tonal hierarchy across both intentionally designed themes: `60%` calm canvas (`#000000` pure black dark; `#fafafa` crisp archival paper light), `35%` layered monochrome surfaces (`#08090c`–`#171a22` dark with `rgba(255,255,255,0.10)` hairlines; `#ffffff` floating cards on `#f1f4f7` wells with `rgba(9,11,16,0.12)` hairlines and two-layer shadows) plus primary ink (`#ffffff` dark, `#050608` light), and `<= 5%` whisper-light emerald (`#10b981` dark / `#0f766e` light) reserved for status marks, `:focus-visible` outlines, the nib breather dot in `<InkwellioLogo />`, nav progress gradient, active card rim speculars, `#post-life` active indicators, and soft compositor-only cursor mist (`<= 0.08` alpha) governed by `packages/ui/src/motion-config.ts`. Every form input and action defines its hover, focus, empty, loading, error, and autofill states.

## 5. Honesty
Nothing is invented — no fabricated writers, match stats, handles, dates, or customer quotes. Every capability described on public pages must correspond to real working functionality in the product, and preview widgets or roadmap notes are labeled as illustrations or draft samples.

## 6. Accessible by default
All color pairs meet WCAG AA/AAA contrast ratios verified programmatically from `packages/ui/src/tokens.ts`. Pages share a unified `<SiteHeader />` / `<SiteFooter />` shell with a skip link (`#main-content`), sticky anchor offsets (`scroll-margin-top`), visible `:focus-visible` rings, `>= 44px` minimum interactive touch targets (including `<MotionToggle />`, `<ThemeToggle />`, `#post-life` stage dots, and password show/hide toggles), `.sr-only` alternatives for visual sequences, and full ambient/scroll motion pause under `prefers-reduced-motion: reduce` or persisted `"Pause motion"`, with header keyboard `"Resume"` overriding OS reduced-motion back to `data-motion="active"`.

## 7. One earned moment of delight
Motion serves comprehension rather than filling every viewport. The landing page earns one signature pinned horizontal-dwell sequence (`#post-life`, `360vh` pinned runway with `24` notches and `1,380 px` horizontal travel across `4` dwell plateaus, clickable `44x44` stage dots, and keyboard-focusable panels) and subtle compositor-only tilt elsewhere, keeping `<= 3` simultaneous animations running at rest in the hero viewport (`2` measured), disabling hover/pointer drag on coarse touch devices, and banning scroll-jacking completely.

## 8. Publication surfaces and the shared reader-page system

These decisions govern the publication page (`/p/[handle]`), the post reading page (`/p/[handle]/[slug]`), and every reader surface that shares their chrome (`/feed`, `/topics`, `/topics/[slug]`, `/search`, `/dashboard`, `/studio/[postId]`, `/settings/privacy`). Token names are normative even where the declaration is not yet present in `globals.css`.

### Publication name
- **Role:** attribution of a publication wherever its name labels content — feed byline, post-page byline, dashboard header, studio status bar, settings account summary, and the publication masthead.
- **Token:** `--font-mono` — `var(--font-ibm-plex-mono), ui-monospace, "SFMono-Regular", monospace` (IBM Plex Mono).
- **Rule:** the publication name uses the mono face in all six locations. Do not substitute the display, reading, or UI face per surface. The handle (`@half-space`) uses the same token, so a name and its handle read as one attribution unit.

### Breadcrumb
- **Role:** one quiet trail on every reader route, with exactly one emphasized current item.
- **Tokens:** the `.publication-breadcrumb` system replaces the older inline `aria-label="Breadcrumb"` markup:
  - `.publication-breadcrumb` — `display: flex`, `align-items: center`, `gap: 0 2px`, `margin: -8px 0 24px`, `color: var(--text-faint)`, `font-size: 0.75rem`.
  - `.publication-breadcrumb-link` — `display: inline-flex`, `justify-content: center`, `min-width: 44px`, `min-height: 44px`, `padding: 0 4px`, `color: var(--text-faint)`.
  - `.publication-breadcrumb-sep` — `color: var(--text-faint)`, `opacity: 0.6`.
  - `.publication-breadcrumb-current` — `color: var(--text-primary)`, `font-family: var(--font-sans)`, `font-size: 0.75rem`, `font-weight: 500`, single-line ellipsis.
- **Rule:** all reader routes use this one system; no route-specific breadcrumb markup, and no second typeface for the current item.

### Card radius
- **Token:** `--radius-card: 16px`.
- **Role:** every card container — feed card, topic card, publication post and follower-gate card, settings section, dashboard onboarding card, studio notice.
- **Rule:** `--radius-card` replaces every `rounded-xl` use (`12px`). Card corners do not vary by page.

### Shadow policy
- **Token:** `--shadow-card` — dark `0 2px 4px rgba(0,0,0,0.72), 0 22px 48px -8px rgba(0,0,0,0.78)`; light `0 2px 4px rgba(9,11,16,0.08), 0 18px 40px -10px rgba(9,11,16,0.14)`.
- **Role:** real overlays only — the studio drawer (`.studio-drawer`) and the mobile workspace sidebar drawer (`.workspace-sidebar`).
- **Rule:** flat bordered cards get `border: 1px solid var(--border-hairline)` and **no** `box-shadow`. Do not use `--shadow-card` to decorate a card that sits in the page flow.

### Reader-page padding
- **Token:** `--reader-page-padding: 5.75rem clamp(1rem, 3vw, 1.5rem) 3.5rem` (top, inline, bottom).
- **Role:** outer padding for the four shared reader pages — `/search`, `/topics`, `/topics/[slug]`, and `/p/[handle]`.
- **Rule:** those pages consume the constant instead of the duplicated inline `PAGE_STYLE` padding values. The post reading page keeps its own `2.5rem` top offset because it follows a different header rhythm.

### Tell removal
- **All-caps:** banned. The only legitimate exception is the followers-only lock badge (`.post-lock-badge`, `.post-gate-badge`). Eyebrows, legends, status labels, and section labels are sentence case.
- **Joined meta strings:** banned. Do not join metadata with `·` (U+00B7) or an em dash (`—`). Render separate elements and use the layout gap.
- **Appended arrows:** banned. Do not append `→` (or prepend `←`) to a link or button label; use a plain label, or an icon with an accessible name.

## 9. Feed cards as a teamsheet row

A feed card is a compact row, not a stack: the date sits in a small fixed-width marker on the left, and the publication name and title stack in the column to its right, the way a teamsheet pairs a number with a name and a role. The marker is a quiet stat — mono, faint, tabular figures — never a badge or an ornament. The title carries the card at display size, the excerpt follows in the reading face, and the lock badge and comment count keep their existing markup and placement. Instrument Serif ships one weight, so the title's presence comes from size and tight tracking, not a heavier cut.

- `.feed-card` — `padding: 18px 22px 16px`; keep `border: 1px solid var(--border-hairline)`, `border-radius: var(--radius-card)`, `background: var(--bg-surface1)`.
- `.feed-card-row` — `display: grid`, `grid-template-columns: 4rem minmax(0, 1fr)`, `column-gap: 1rem`, `align-items: start`.
- `.feed-card-marker` — `font-variant-numeric: tabular-nums`, `padding-top: 15px`.
- `.feed-date` — `display: block`, `font-family: var(--font-mono)`, `font-size: 0.625rem`, `line-height: 1.4`, `color: var(--text-faint)`.
- `.feed-card-body` — `min-width: 0`.
- `.feed-card-title` — `margin: 6px 0 0`, `font-family: var(--font-display)`, `font-size: clamp(1.625rem, 3vw, 2rem)`, `font-weight: 400`, `letter-spacing: -0.02em`, `line-height: 1.12`.
- `.feed-excerpt` — `margin: 10px 0 0`, `max-width: 64ch`, `font-family: var(--font-serif)`, `font-size: 1rem`, `line-height: 1.62`, `color: var(--text-muted)`.
- `.feed-publication`, `.feed-lock-action`, `.feed-topic-chip` — `min-height: 44px` so every control in the row keeps the documented touch target.
- `@media (max-width: 640px)` — `.feed-card` drops to `padding: 16px 18px 14px`; the marker column stays `4rem` so the date never reflows.

## 10. Pull-quotes as tactics annotations

A blockquote the writer authored is the only pull-quote the reader sees: the renderer wraps that blockquote in a figure with a mono label (`Margin note`) and a short diagonal accent line, the way a tactics diagram marks a run or a pass. The label and line are structural annotation, not football iconography. No quote is extracted from body text, and a post without a blockquote renders exactly as before. The quote keeps the reading face, the label keeps the mono face, and the line uses the existing accent token at the same low opacity as the rest of the system.

- `.editorial-pullquote` — `position: relative`, `margin: 2em 0`, `padding: 0 0 0 2rem`.
- `.editorial-pullquote-label` — `margin: 0 0 0.6rem`, `font-family: var(--font-mono)`, `font-size: 0.625rem`, `line-height: 1.4`, `color: var(--text-faint)`.
- `.editorial-pullquote-label::before` — `content: ""`, `position: absolute`, `left: 0.15rem`, `top: 0.55rem`, `width: 1.35rem`, `height: 1px`, `background: var(--accent)`, `opacity: 0.55`, `transform: rotate(34deg)`, `transform-origin: left center`.
- `.editorial-pullquote blockquote` — `margin: 0`, `padding: 0`, `border: 0`, `color: var(--text-primary)`, `font-family: var(--font-serif)`, `font-size: 1.125rem`, `font-style: normal`, `line-height: 1.6`.
- `.editorial-pullquote blockquote p` — `margin: 0 0 0.85em`; `p:last-child` drops to `0`.
- **Rule:** the figure is emitted only for an authored `<blockquote>`; a body without one gets no label, no line, and no wrapper.

## 11. Studio as a notebook

The studio is a notebook, not a form. The status line reports save health in the mono face, small and faint, with a dot that stays neutral unless something is wrong: colour appears only for a conflict or a failed save, never for a successful one. The writing surface carries the page. The title sits in the display serif and the story body uses the same reading face, size and line height as the published post, on bare canvas with no card, fill or border. Chrome stays at the edges: the back link and the settings toggle are text-only targets, and the only bordered control in the bar is the write/preview switch. Nothing inside the measure competes with the words.

- `.studio-topbar-status` — `font-size: 0.6875rem`, `color: var(--text-faint)`, `gap: 0.5rem`.
- `.studio-status-dot` — `width: 5px`, `height: 5px`, `opacity: 0.7`.
- `.studio-back-link` — `border: 0`, `color: var(--text-muted)`; hover `background: var(--bg-surface1)`.
- `.studio-inspector-toggle` — `border: 0`; hover `background: var(--bg-surface1)`.
- `.studio-title-input` — `border: 0`, `border-bottom: 1px solid transparent` (`focus`: `border-bottom-color: var(--border-hairline)`), `background: transparent`, `font-family: var(--font-display)`, `font-size: clamp(2rem, 4vw, 2.75rem)`, `line-height: 1.12`.
- `.studio-story-textarea` — `border: 0`, `background: transparent`, `font-family: var(--font-editorial), var(--font-newsreader), Georgia, serif`, `font-size: 1.0625rem`, `line-height: 1.7`, `min-height: 64vh`.
- **Rule:** the dot encodes save health, not publication state — `var(--text-faint)` normally, `var(--status-amber)` on conflict or failure, never `var(--status-live)`.
- **Rule:** rendering only. Autosave timing, the visibility drawer, slug rename, topics, preview, byte limits and Ctrl+S keep their behaviour.

## 12. Live scores as a quiet strip

The topics directory gains one strip of live and recent football scores for the top five European leagues, because a reader arriving at a topics page is usually arriving on a matchday. The strip is a reading aid, not a product surface: it sits under the page header and above the topic grid, states real fixtures only, and never competes with the directory. It is deliberately not on the landing page, and it adds no new colour, type or radius token. Scores are data, so they take the mono face and tabular figures, the same convention the handle and feed date already set.

### Data source and window
- **Provider:** football-data.org v4 (`/matches`), one request for the five competition codes `PL`, `PD`, `SA`, `BL1`, `FL1`.
- **Window:** yesterday through tomorrow, so a match that finished late, a live match, and the next fixture all appear without a second request.
- **Selection:** live matches first (`IN_PLAY`, `PAUSED`), then the most recently finished, then the next scheduled kick-offs, capped at `10` rows in competition order `PL`, `PD`, `SA`, `BL1`, `FL1`.
- **Config:** `FOOTBALL_DATA_API_KEY` is required to show the strip and is read from the environment only, never committed. `FOOTBALL_DATA_API_URL` overrides the provider base URL for offline verification and tests; its default is the public v4 endpoint.

### Surface and type
- `.scores-strip` — flat bordered card: `background: var(--bg-surface1)`, `border: 1px solid var(--border-hairline)`, `border-radius: var(--radius-card)`, **no** `box-shadow`, `padding: 18px 22px`, `margin-bottom: 32px`, `min-width: 0`.
- `.scores-strip-heading` — `font-family: var(--font-mono)`, `font-size: 0.6875rem`, `line-height: 1.4`, `color: var(--text-faint)`, sentence case.
- `.scores-league` — `font-family: var(--font-mono)`, `font-size: 0.625rem`, `line-height: 1.4`, `color: var(--text-faint)`, sentence case, one line above its matches.
- `.scores-row` — `display: grid`, `grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr)`, `column-gap: 12px`, `align-items: baseline`, `padding: 8px 0`, separated by `border-top: 1px solid var(--border-hairline)` after the first row. Team names use `var(--font-sans)`, `font-size: 0.875rem`, and `min-width: 0` with truncation so a long name never widens the page.
- `.scores-team-home` — right aligned; `.scores-team-away` — left aligned.
- `.scores-score` — `font-family: var(--font-mono)`, `font-variant-numeric: tabular-nums`, `font-size: 0.875rem`, `color: var(--text-primary)`, fixed `min-width: 3.5rem`, centred; a fixture with no score renders `vs` in `var(--text-faint)` instead of a fabricated `0–0`.
- `.scores-status` — `font-family: var(--font-mono)`, `font-size: 0.625rem`, `line-height: 1.4`, `color: var(--text-faint)`. Live status is the only accent use: `.scores-live-dot` is a `5px` dot in `var(--status-live)` at `0.7` opacity plus a sentence-case `Live` label. Finished shows `FT`; scheduled shows the kick-off time in the reader's locale.
- **No all-caps, joined meta strings, or appended arrows.** League and status labels stay sentence case, and no row joins fields with `·` or an em dash.

### States and failure
- **No key:** render nothing. The strip is a feature flag, not an error.
- **Configured but unreachable, non-200, rate-limited, malformed, or timed out (`5s`):** serve the last successful snapshot while it is at most `5 minutes` old. If there is no usable snapshot, render the quiet `.scores-unavailable` line (`Scores unavailable`, mono, `var(--text-faint)`). A provider failure never throws out of the page, never logs the key, and never blocks `listTopics`.
- **No matches in the window:** render nothing; an empty strip is noise.

### Caching and resilience
- **Fresh window:** normalized successful snapshots are cached in memory for `75s` per server instance. A request inside that window returns the cached snapshot without contacting the provider.
- **Single-flight:** concurrent cache misses share one in-flight provider request, so a burst of `/topics` loads produces one upstream call rather than one per visitor.
- **Stale fallback:** if a refresh fails, the last successful snapshot is served while it is at most `5 minutes` old. The quiet unavailable state appears only when there is no usable snapshot.
- **What is cached:** only snapshots with at least one match. Empty windows and failures are never cached as success, and a later successful refresh replaces the stale entry.
- **Scope:** in-process memory only, per server instance; no shared cache or new infrastructure. The cache key includes the provider URL, key, and the yesterday-to-tomorrow window, so a midnight rollover starts a new entry.

### Accessibility and layout
- The strip is a `<section aria-labelledby="scores-heading">` with an `h2`; rows are a definition-free list, not a table, so screen readers hear `Home Team, score, Away Team, status` in order.
- Any interactive element added later keeps the `>= 44px` target; the current strip contains none.
- Zero horizontal overflow at `390px` and `1440px`: team columns truncate, the score column never grows, and the strip inherits the page inline padding.
- No animation: the live dot is static so reduced-motion needs no special case.
