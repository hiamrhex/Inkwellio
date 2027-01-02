import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const srcRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../src",
);

function source(relativePath: string): string {
  return fs.readFileSync(path.join(srcRoot, relativePath), "utf8");
}

describe("studio read models stay behind module interfaces", () => {
  it("keeps Drizzle and raw schema joins out of the studio server read module", () => {
    const serverData = source("components/studio/server-data.ts");
    expect(serverData).not.toMatch(/from ["']drizzle-orm["']/);
    expect(serverData).not.toMatch(/@\/modules\/[^"']+\/schema/);
    expect(serverData).not.toMatch(
      /\b(draftState|postComments|postRevisions|postSlugHistory|publicationFollows|readerPreferences|postTopics)\b/,
    );
  });

  it("does not export raw Drizzle tables from module indexes", () => {
    for (const moduleName of ["posts", "publications", "topics"]) {
      const index = source(`modules/${moduleName}/index.ts`);
      expect(index, `${moduleName}/index.ts still exports raw tables`).not.toMatch(
        /export\s*\{[^}]*\}\s*from\s*["']\.\/schema["']/,
      );
    }
  });
});
