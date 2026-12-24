/**
 * Focus-ring clipping regression guards for the review-focus slice.
 *
 * The reviewer's keyboard harness found clipped rings in three in-app scroll
 * regions (studio mode switch, feed topic pills, workspace sidebar), an
 * off-screen closed mobile drawer still in the tab order, and full-width scrim
 * buttons clipped at the viewport edge. Keep their CSS contracts locked.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(
  path.resolve(__dirname, "../src/app/globals.css"),
  "utf8",
);

type CssRule = { selector: string; declarations: string };

function parseRules(source: string): CssRule[] {
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: CssRule[] = [];
  const parseBlock = (text: string) => {
    let i = 0;
    while (i < text.length) {
      while (i < text.length && /[\s;]/.test(text[i])) i++;
      if (i >= text.length) break;
      const start = i;
      while (i < text.length && text[i] !== "{" && text[i] !== ";") i++;
      if (i >= text.length) break;
      const prelude = text.slice(start, i).replace(/\s+/g, " ").trim();
      if (text[i] === ";") {
        i++;
        continue;
      }
      let depth = 1;
      let j = i + 1;
      while (j < text.length && depth > 0) {
        if (text[j] === "{") depth++;
        else if (text[j] === "}") depth--;
        j++;
      }
      const inner = text.slice(i + 1, j - 1);
      if (prelude.startsWith("@")) {
        // Recurse into conditional/grouping at-rules so rules nested in
        // @media / @supports / @layer blocks are inspected too.
        if (!/^@(?:-webkit-)?keyframes/i.test(prelude) && inner.includes("{")) {
          parseBlock(inner);
        }
      } else if (prelude.length > 0) {
        rules.push({ selector: prelude, declarations: inner.replace(/\s+/g, " ") });
      }
      i = j;
    }
  };
  parseBlock(stripped);
  return rules;
}

const rules = parseRules(css);

function rulesFor(selector: string): CssRule[] {
  return rules.filter((rule) => rule.selector === selector);
}

function hasDeclaration(declarations: string, property: string, value: RegExp): boolean {
  return new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*${value.source}`, "i").test(declarations);
}

describe("review focus-ring CSS guards", () => {
  it("keeps the global 2px focus ring and offset unchanged", () => {
    const globalFocus = rulesFor(":focus-visible");
    expect(globalFocus.length).toBeGreaterThan(0);
    expect(
      globalFocus.some(
        (rule) =>
          hasDeclaration(rule.declarations, "outline", /2px solid var\(--focus-ring\)/) &&
          hasDeclaration(rule.declarations, "outline-offset", /2px/),
      ),
    ).toBe(true);
  });

  it("does not clip the studio Write/Preview switch and rounds its end buttons", () => {
    const switchRules = rulesFor(".studio-mode-switch");
    expect(switchRules.length).toBeGreaterThan(0);
    for (const rule of switchRules) {
      expect(hasDeclaration(rule.declarations, "overflow", /hidden/)).toBe(false);
    }
    const first = rulesFor(".studio-mode-btn:first-child");
    const last = rulesFor(".studio-mode-btn:last-child");
    expect(
      first.some(
        (rule) =>
          hasDeclaration(rule.declarations, "border-top-left-radius", /9999px/) &&
          hasDeclaration(rule.declarations, "border-bottom-left-radius", /9999px/),
      ),
    ).toBe(true);
    expect(
      last.some(
        (rule) =>
          hasDeclaration(rule.declarations, "border-top-right-radius", /9999px/) &&
          hasDeclaration(rule.declarations, "border-bottom-right-radius", /9999px/),
      ),
    ).toBe(true);
  });

  it("pads the feed topic scrollport so all ring edges fit inside the clip box", () => {
    const feedTopics = rulesFor(".feed-topics");
    expect(feedTopics.length).toBeGreaterThan(0);
    const rule = feedTopics.find((candidate) =>
      hasDeclaration(candidate.declarations, "overflow-x", /auto/),
    );
    expect(rule).toBeDefined();
    expect(hasDeclaration(rule!.declarations, "margin", /12px -4px 4px/)).toBe(true);
    expect(hasDeclaration(rule!.declarations, "padding", /4px 4px 8px/)).toBe(true);
    expect(hasDeclaration(rule!.declarations, "scroll-padding", /4px/)).toBe(true);
  });

  it("scrolls a keyboard-focused topic pill fully into the row", () => {
    const feedSource = fs.readFileSync(
      path.resolve(__dirname, "../src/components/feed/feed-view.tsx"),
      "utf8",
    );
    expect(feedSource).toContain('className="feed-topics"');
    expect(feedSource).toContain("onFocus={keepTopicPillVisible}");
    expect(feedSource).toContain('target.scrollIntoView({ block: "nearest", inline: "nearest" })');
  });

  it("keeps scroll padding on in-app scroll regions and hides the closed mobile drawer", () => {
    const sidebarScroll = rules.find(
      (rule) =>
        rule.selector.split(",").some((part) => part.trim() === ".workspace-sidebar") &&
        hasDeclaration(rule.declarations, "scroll-padding-block", /6px/),
    );
    expect(sidebarScroll).toBeDefined();
    const drawerScroll = rules.find(
      (rule) =>
        rule.selector.split(",").some((part) => part.trim() === ".studio-drawer-body") &&
        hasDeclaration(rule.declarations, "scroll-padding-block", /6px/),
    );
    expect(drawerScroll).toBeDefined();
    const mobileSidebar = rulesFor(".workspace-sidebar").find(
      (rule) =>
        hasDeclaration(rule.declarations, "transform", /translateX\(-100%\)/) &&
        hasDeclaration(rule.declarations, "visibility", /hidden/) &&
        hasDeclaration(rule.declarations, "transition", /transform[^;]*visibility\s+0s/),
    );
    expect(mobileSidebar).toBeDefined();
    const openSidebar = rulesFor('.workspace-sidebar[data-open="true"]');
    expect(
      openSidebar.some((rule) => hasDeclaration(rule.declarations, "visibility", /visible/)),
    ).toBe(true);
  });

  it("keeps full-viewport scrim focus rings inside the viewport clip", () => {
    for (const selector of [
      ".workspace-drawer-scrim:focus-visible",
      ".studio-drawer-scrim:focus-visible",
      ".feed-tune-scrim:focus-visible",
    ]) {
      const scrimRule = rules.find(
        (rule) =>
          rule.selector.split(",").some((part) => part.trim() === selector) &&
          hasDeclaration(rule.declarations, "outline-offset", /-2px/),
      );
      expect(scrimRule, selector).toBeDefined();
    }
  });
});
