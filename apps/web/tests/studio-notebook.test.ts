import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { StudioEditor } from "../src/components/studio/studio-editor";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

/**
 * Guard for docs/design/principles.md section 11 (Studio as a notebook):
 *
 *   - the save status is a quiet mono line at 11px in faint ink, with a 5px
 *     neutral dot that only turns amber for a conflict or a failed save;
 *   - the back link and the settings toggle are text-only chrome, so the only
 *     bordered control in the bar is the write/preview switch;
 *   - the writing surface keeps the published reading face, size and measure
 *     with no card, fill or border, and the story field owns the viewport;
 *   - autosave, the drawer, preview, byte limits and Ctrl+S are untouched.
 *
 * The live behaviour (a real PUT /draft, drawer focus and Escape, preview
 * round-trip) is exercised in tests/verify/design-tells-cdp.mjs.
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

function cssValue(block: string, property: string): string | null {
  const match = block.match(new RegExp(`${property}:\\s*([^;]+);`));
  return match ? match[1].trim() : null;
}

const css = source("../src/app/globals.css");
const principles = source("../../../docs/design/principles.md");
const editor = source("../src/components/studio/studio-editor.tsx");

const baseProps = {
  postId: "post-1",
  publicationSlug: "full-time-notes",
  publicationName: "Full Time Notes",
  initialSlug: "a-published-post",
  initialVisibility: "public" as const,
  initialTopics: [],
  curatedTopics: [],
};

const publishedHtml = renderToStaticMarkup(
  createElement(StudioEditor, {
    ...baseProps,
    initialStatus: "published",
    initialVersion: 3,
    initialTitle: "A published post",
    initialBodyMarkdown: "Body copy.",
  }),
);

const draftHtml = renderToStaticMarkup(
  createElement(StudioEditor, {
    ...baseProps,
    initialStatus: "draft",
    initialVersion: 0,
    initialTitle: "",
    initialBodyMarkdown: "",
  }),
);

describe("section 11 is documented before it ships", () => {
  it("records the quiet status line and the notebook surface", () => {
    expect(principles).toContain("## 11. Studio as a notebook");
    expect(principles).toContain("0.6875rem");
    expect(principles).toContain("opacity: 0.7");
    expect(principles).toContain("min-height: 64vh");
  });
});

describe("the status line stays quiet", () => {
  it("sets an 11px faint mono line", () => {
    const status = cssBlock(css, ".studio-topbar-status");
    expect(status, ".studio-topbar-status rule is missing").not.toBe("");
    expect(cssValue(status, "font-size")).toBe("0.6875rem");
    expect(cssValue(status, "color")).toBe("var(--text-faint)");
    expect(cssValue(status, "gap")).toBe("0.5rem");
    expect(cssValue(status, "font-family")).toBe("var(--font-mono)");
  });

  it("keeps the status dot small and neutral", () => {
    const dot = cssBlock(css, ".studio-status-dot");
    expect(dot, ".studio-status-dot rule is missing").not.toBe("");
    expect(cssValue(dot, "width")).toBe("5px");
    expect(cssValue(dot, "height")).toBe("5px");
    expect(cssValue(dot, "opacity")).toBe("0.7");
  });

  it("renders the dot faint for a healthy save, never live green", () => {
    expect(publishedHtml).toContain('class="studio-topbar-status"');
    expect(publishedHtml).toContain("<span>Saved</span>");
    expect(publishedHtml).toContain("<span>v3</span>");
    expect(publishedHtml).toContain("Full Time Notes");
    expect(publishedHtml).toContain("background-color:var(--text-faint)");
    expect(publishedHtml).not.toContain("--status-live");
    expect(draftHtml).toContain("background-color:var(--text-faint)");
    expect(draftHtml).not.toContain("--status-live");
  });

  it("keeps amber as the only error colour", () => {
    const dotColor = editor.slice(
      editor.indexOf("const statusDotColor"),
      editor.indexOf("const actionsLocked"),
    );
    expect(dotColor, "statusDotColor block is missing").toContain("var(--status-amber)");
    expect(dotColor).toContain("var(--text-faint)");
    expect(dotColor).not.toContain("--status-live");
  });
});

describe("chrome gives way to the writing surface", () => {
  it("makes the back link and settings toggle text-only", () => {
    const back = cssBlock(css, ".studio-back-link");
    expect(back, ".studio-back-link rule is missing").not.toBe("");
    expect(cssValue(back, "border")).toBe("0");
    expect(cssValue(back, "color")).toBe("var(--text-muted)");

    const toggle = cssBlock(css, ".studio-inspector-toggle");
    expect(toggle, ".studio-inspector-toggle rule is missing").not.toBe("");
    expect(cssValue(toggle, "border")).toBe("0");
  });

  it("matches the published reading face, size and line height", () => {
    const body = cssBlock(css, ".studio-story-textarea");
    expect(body, ".studio-story-textarea rule is missing").not.toBe("");
    expect(cssValue(body, "border")).toBe("0");
    expect(cssValue(body, "background")).toBe("transparent");
    expect(cssValue(body, "font-size")).toBe("1.0625rem");
    expect(cssValue(body, "line-height")).toBe("1.7");
    expect(cssValue(body, "min-height")).toBe("64vh");
    expect(cssValue(body, "font-family")).toContain("var(--font-editorial)");
  });

  it("keeps the title in the display serif on bare canvas", () => {
    const title = cssBlock(css, ".studio-title-input");
    expect(title, ".studio-title-input rule is missing").not.toBe("");
    expect(cssValue(title, "border")).toBe("0");
    expect(cssValue(title, "background")).toBe("transparent");
    expect(cssValue(title, "font-family")).toBe("var(--font-display)");
    expect(cssValue(title, "font-size")).toBe("clamp(2rem, 4vw, 2.75rem)");
  });

  it("renders the bare title and story fields", () => {
    expect(publishedHtml).toContain('class="studio-title-input"');
    expect(publishedHtml).toContain('class="studio-story-textarea"');
    expect(publishedHtml).toContain('id="post-title"');
    expect(publishedHtml).toContain('id="post-body"');
  });
});

describe("the settings drawer is a keyboard-safe dialog", () => {
  it("announces the drawer as a modal dialog and traps Tab inside it", () => {
    expect(publishedHtml).toContain('role="dialog"');
    expect(publishedHtml).toContain('aria-modal="true"');
    expect(publishedHtml).toContain('aria-labelledby="studio-settings-title"');
    expect(publishedHtml).toContain('id="studio-settings-title"');
    expect(editor).toContain("drawerRef");
    expect(editor).toContain('event.key !== "Tab"');
    expect(editor).toContain("event.preventDefault()");
    expect(editor).toContain("event.shiftKey");
  });
});

describe("behaviour is untouched", () => {
  it("keeps the debounce, autosave, Ctrl+S and drawer wiring", () => {
    expect(editor).toContain("1_500");
    expect(editor).toContain('saveDraftNow("auto")');
    expect(editor).toContain('saveDraftNow("manual")');
    expect(editor).toContain('event.key.toLowerCase() === "s"');
    expect(editor).toContain('event.key === "Escape"');
    expect(publishedHtml).toContain('aria-controls="studio-settings-drawer"');
    expect(publishedHtml).toContain('aria-pressed="true"');
  });
});
