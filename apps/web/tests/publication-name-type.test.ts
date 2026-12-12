import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import RouteError from "../src/app/error";
import NotFound from "../src/app/not-found";
import { AuthGuardCard } from "../src/components/studio/auth-guard-card";

/**
 * Static regression guard for docs/design/principles.md sections 2 and 8:
 *
 *   - the publication name is attribution and uses --font-mono everywhere it
 *     labels content (feed byline, post-page byline, dashboard header, studio
 *     status bar, settings account summary). The publication page masthead
 *     title is not attribution and stays on --font-display.
 *   - onboarding, error, guard and notice headings that were wearing Tailwind's
 *     `font-serif` (Newsreader) use the display token instead, as inline
 *     `fontFamily: "var(--font-display)"`.
 *   - the error, not-found and auth-guard headings carry that family in the
 *     markup they actually render, not just in source.
 *
 * The DOM-level proof that the computed family is what we claim lives in
 * tests/verify/reader-type-cdp.mjs; this file is the fast contract guard.
 */

function source(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

function cssBlock(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) return "";
  const end = css.indexOf("}", start);
  return css.slice(start, end === -1 ? undefined : end);
}

function elementAt(src: string, anchor: string, tag: string, span = 320): string {
  const at = src.indexOf(anchor);
  if (at === -1) return "";
  const start = src.lastIndexOf(`<${tag}`, at);
  if (start === -1) return "";
  return src.slice(start, start + span);
}

/** Every `<tag …>`-block containing `anchor`, in source order. */
function allElementsAt(src: string, anchor: string, tag: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}>`, "g");
  for (const match of src.matchAll(re)) {
    if (match[0].includes(anchor)) out.push(match[0]);
  }
  return out;
}

const css = source("../src/app/globals.css");
const feed = source("../src/components/feed/feed-view.tsx");
const post = source("../src/app/p/[handle]/[slug]/page.tsx");
const dashboard = source("../src/components/studio/dashboard-client.tsx");
const studio = source("../src/components/studio/studio-editor.tsx");
const settings = source("../src/components/studio/settings-privacy-client.tsx");
const publicationPage = source("../src/app/p/[handle]/page.tsx");
const dashboardPage = source("../src/app/dashboard/page.tsx");
const privacyPage = source("../src/app/settings/privacy/page.tsx");
const studioPage = source("../src/app/studio/[postId]/page.tsx");
const routeError = source("../src/app/error.tsx");
const notFoundPage = source("../src/app/not-found.tsx");
const authGuard = source("../src/components/studio/auth-guard-card.tsx");

const DISPLAY = '{ fontFamily: "var(--font-display)"';
const MONO = "font-mono";

describe("publication name is mono wherever it attributes content", () => {
  it("feed byline uses the mono face", () => {
    const link = elementAt(feed, "feed-publication ${FOCUS_RING}", "Link");
    expect(link, "feed byline link is missing").not.toBe("");
    expect(link).toContain("feed-publication");
    expect(link).toContain("{post.publication.name}");
    expect(cssBlock(css, ".feed-publication"), ".feed-publication rule is missing").toContain(
      "font-family: var(--font-mono)",
    );
  });

  it("post-page byline uses the mono face", () => {
    const links = allElementsAt(post, "{publication.name}", "Link");
    expect(links.length, "post byline link is missing").toBeGreaterThan(0);
    expect(links.some((link) => link.includes(MONO))).toBe(true);
  });

  it("dashboard header is already mono and is left alone", () => {
    const meta = allElementsAt(dashboard, "{publication.name}", "div")[0] ?? "";
    expect(meta, "dashboard publication meta is missing").not.toBe("");
    expect(meta).toContain("workspace-pub-meta");
    expect(meta).toContain(MONO);
  });

  it("studio status bar is already mono and is left alone", () => {
    const status = elementAt(studio, "studio-topbar-status", "span", 700);
    expect(status, "studio status bar is missing").not.toBe("");
    expect(status).toContain("studio-topbar-status");
    expect(status).toContain("{publicationName}");
    expect(cssBlock(css, ".studio-topbar-status")).toContain(
      "font-family: var(--font-mono)",
    );
  });

  it("settings account summary uses the mono face", () => {
    const paras = allElementsAt(settings, "{publication.name}", "p");
    expect(paras.length, "settings publication name is missing").toBeGreaterThan(0);
    expect(paras.some((para) => para.includes(MONO))).toBe(true);
    expect(paras.every((para) => !para.includes("font-serif"))).toBe(true);
  });

  it("leaves the publication masthead title on the display face", () => {
    const title = elementAt(publicationPage, "publication-masthead-title", "h1", 200);
    expect(title, "publication masthead title is missing").not.toBe("");
    expect(cssBlock(css, ".publication-masthead-title")).toContain(
      "font-family: var(--font-display)",
    );
  });
});

describe("display headings use the display token, not Tailwind's serif", () => {
  const HEADINGS = [
    { label: "dashboard onboarding", src: dashboard, anchor: "Create publication" },
    { label: "settings erased state", src: settings, anchor: "Account deleted" },
    { label: "settings normal state", src: settings, anchor: "Account &amp; Privacy Settings" },
    { label: "studio trash notice", src: studio, anchor: "This post is in trash" },
    { label: "dashboard unavailable state", src: dashboardPage, anchor: "Dashboard temporarily unavailable" },
    { label: "settings unavailable state", src: privacyPage, anchor: "Settings temporarily unavailable" },
    { label: "studio unavailable state", src: studioPage, anchor: "Studio temporarily unavailable" },
    { label: "route error boundary", src: routeError, anchor: "Something went wrong" },
    { label: "not-found page", src: notFoundPage, anchor: "There is nothing at this address." },
    { label: "auth guard card", src: authGuard, anchor: "Sign in required" },
  ] as const;

  for (const { label, src, anchor } of HEADINGS) {
    it(`${label} renders in var(--font-display)`, () => {
      const heading = elementAt(src, anchor, "h1", 320);
      expect(heading, `${label} heading is missing`).not.toBe("");
      expect(heading).toContain(DISPLAY);
      expect(heading).not.toContain("font-serif");
    });
  }

  it("still defines the display token as Instrument Serif", () => {
    expect(css).toContain("--font-display: var(--font-instrument-serif)");
    expect(css).toContain("--font-mono: var(--font-ibm-plex-mono)");
  });
});

describe("the rendered error and guard headings declare the display family", () => {
  function headingTag(html: string): string {
    return html.match(/<h1\b[^>]*>/)?.[0] ?? "";
  }

  const RENDERED = [
    [
      "route error boundary",
      renderToStaticMarkup(
        createElement(RouteError, {
          error: Object.assign(new Error("drill"), { digest: "drill-1" }),
          reset: () => {},
        }),
      ),
    ],
    ["not-found page", renderToStaticMarkup(createElement(NotFound))],
    ["auth guard card", renderToStaticMarkup(createElement(AuthGuardCard))],
  ] as const;

  for (const [label, html] of RENDERED) {
    it(`${label} h1 carries font-family:var(--font-display)`, () => {
      const tag = headingTag(html);
      expect(tag, `${label} h1 is missing from markup`).not.toBe("");
      expect(tag).toContain('style="font-family:var(--font-display)"');
      expect(tag).not.toContain("font-serif");
    });
  }
});