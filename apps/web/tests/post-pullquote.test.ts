import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarkdownRenderer } from "../src/modules/posts/render/component";

/**
 * Static and render guard for docs/design/principles.md section 10:
 *
 *   - only an authored <blockquote> becomes a pull-quote: the renderer wraps it
 *     in a figure with a mono "Margin note" label and a short diagonal accent
 *     line, and a body without a blockquote is untouched;
 *   - the quote keeps the reading face, the label keeps the mono face, and the
 *     connector uses the existing accent token at low opacity;
 *   - no quote text is extracted from surrounding paragraphs.
 *
 * The browser-level proof (computed geometry, overflow, 44px controls) lives in
 * tests/verify/design-tells-cdp.mjs.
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
const renderer = source("../src/modules/posts/render/component.tsx");

describe("section 10 is documented before it ships", () => {
  it("records the direction and the exact connector values", () => {
    expect(principles).toContain("## 10. Pull-quotes as tactics annotations");
    expect(principles).toContain("Margin note");
    expect(principles).toContain("rotate(34deg)");
    expect(principles).toContain("opacity: 0.55");
  });
});

describe("pull-quote styling", () => {
  it("sits a short diagonal connector beside a mono label", () => {
    const figure = cssBlock(css, ".editorial-pullquote");
    expect(figure, ".editorial-pullquote rule is missing").not.toBe("");
    expect(cssValue(figure, "position")).toBe("relative");
    expect(cssValue(figure, "margin")).toBe("2em 0");
    expect(cssValue(figure, "padding")).toBe("0 0 0 2rem");

    const label = cssBlock(css, ".editorial-pullquote-label");
    expect(label, ".editorial-pullquote-label rule is missing").not.toBe("");
    expect(cssValue(label, "font-family")).toBe("var(--font-mono)");
    expect(cssValue(label, "font-size")).toBe("0.625rem");
    expect(cssValue(label, "color")).toBe("var(--text-faint)");

    const connector = cssBlock(css, ".editorial-pullquote-label::before");
    expect(connector, "connector rule is missing").not.toBe("");
    expect(cssValue(connector, "position")).toBe("absolute");
    expect(cssValue(connector, "width")).toBe("1.35rem");
    expect(cssValue(connector, "height")).toBe("1px");
    expect(cssValue(connector, "background")).toBe("var(--accent)");
    expect(cssValue(connector, "opacity")).toBe("0.55");
    expect(cssValue(connector, "transform")).toBe("rotate(34deg)");
    expect(cssValue(connector, "transform-origin")).toBe("left center");
  });

  it("keeps the quote in the reading face and the existing ink", () => {
    const quote = cssBlock(css, ".editorial-pullquote blockquote");
    expect(quote, "pull-quote blockquote rule is missing").not.toBe("");
    expect(cssValue(quote, "font-family")).toBe("var(--font-serif)");
    expect(cssValue(quote, "font-size")).toBe("1.125rem");
    expect(cssValue(quote, "font-style")).toBe("normal");
    expect(cssValue(quote, "color")).toBe("var(--text-primary)");
    expect(cssValue(quote, "margin")).toBe("0");
    expect(cssValue(quote, "padding")).toBe("0");
    expect(cssValue(quote, "border")).toBe("0");
  });
});

describe("only an authored blockquote is styled", () => {
  it("wraps a blockquote in the annotation figure", () => {
    expect(renderer).toContain('blockquote({ children })');
    expect(renderer).toContain('<figure className="editorial-pullquote">');
    expect(renderer).toContain(
      '<figcaption className="editorial-pullquote-label">Margin note</figcaption>',
    );
    expect(renderer).toContain("<blockquote>{children}</blockquote>");
  });

  it("renders the figure when the Markdown contains a blockquote", () => {
    const html = renderToStaticMarkup(
      createElement(MarkdownRenderer, {
        content: "Before the quote.\n\n> The trap had been set correctly.\n\nAfter the quote.",
      }),
    );
    expect(html).toContain('class="editorial-pullquote"');
    expect(html).toContain("Margin note");
    expect(html).toContain("<blockquote>");
    expect(html).toContain("The trap had been set correctly.");
  });

  it("leaves a body without a blockquote untouched", () => {
    const html = renderToStaticMarkup(
      createElement(MarkdownRenderer, {
        content: "A plain paragraph that looks quotable but was not marked up.",
      }),
    );
    expect(html).not.toContain("editorial-pullquote");
    expect(html).not.toContain("Margin note");
  });
});
