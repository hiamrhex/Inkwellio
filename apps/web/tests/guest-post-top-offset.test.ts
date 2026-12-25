import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Static regression guard for the guest post reading page under the fixed
 * 60px SiteShell header. With the plain 2.5rem inline top padding the
 * breadcrumb row starts at y=32 and overlaps `.nav-logo` on narrow viewports.
 * Signed-in readers use WorkspaceShell and keep the existing rhythm; desktop
 * guest layout also stays unchanged because the header and breadcrumb are
 * horizontally separated there.
 */
function source(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

const page = source("../src/app/p/[handle]/[slug]/page.tsx");

describe("guest post reading page clears the fixed header on narrow viewports", () => {
  it("keeps the existing 2.5rem inline top offset for the signed-in shell", () => {
    expect(page).toContain('paddingTop: "2.5rem"');
  });

  it("gives only the guest post main a responsive top offset that clears the fixed header", () => {
    // On narrow viewports the guest reader needs the shared 5.75rem reader
    // top padding (as on /p/[handle], /topics, /search), while desktop guest
    // layout stays at 2.5rem.
    expect(page).toContain("max-[960px]:pt-[5.75rem]");
    expect(page).toContain("pt-[2.5rem]");
    expect(page).toContain("paddingTop: undefined");
  });

  it("applies the responsive class and style only when there is no session", () => {
    expect(page).toMatch(
      /session === null\s*\?\s*"reader-main pt-\[2\.5rem\] max-\[960px\]:pt-\[5\.75rem\]"\s*:\s*"reader-main"/,
    );
    expect(page).toMatch(/session === null\s*\?\s*GUEST_PAGE_STYLE\s*:\s*PAGE_STYLE/);
  });
});
