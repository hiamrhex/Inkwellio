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
