import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../../..");
const css = fs.readFileSync(path.join(root, "apps/web/src/app/globals.css"), "utf8");

function extractBlock(pattern: RegExp): string {
  const match = pattern.exec(css);
  if (!match) throw new Error(`custom-property block not found: ${pattern}`);
  return match[1];
}

function parseTokens(body: string): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const match of body.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    const name = match[1];
    if (tokens.has(name)) throw new Error(`duplicate custom property --${name}`);
    tokens.set(name, match[2].replace(/\s+/g, " ").trim());
  }
  return tokens;
}

const light = parseTokens(extractBlock(/\[data-theme="light"\]\s*\{([^}]*)\}/));
const mirror = parseTokens(
  extractBlock(
    /@media\s*\(prefers-color-scheme:\s*light\)\s*\{\s*:root:not\(\[data-theme\]\)\s*\{([^}]*)\}/,
  ),
);

describe("theme token mirror", () => {
  it("declares the same custom-property names in [data-theme=light] and the prefers-color-scheme light mirror", () => {
    expect(light.size).toBeGreaterThan(0);
    expect(mirror.size).toBeGreaterThan(0);
    const lightNames = [...light.keys()].sort();
    const mirrorNames = [...mirror.keys()].sort();
    expect(mirrorNames.filter((name) => !light.has(name)), "mirror-only custom properties").toEqual([]);
    expect(lightNames.filter((name) => !mirror.has(name)), "light-only custom properties").toEqual([]);
    expect(mirrorNames).toEqual(lightNames);
  });

  it("gives every mirrored custom property the same value as [data-theme=light]", () => {
    const mismatches = [];
    for (const [name, mirrorValue] of mirror) {
      const lightValue = light.get(name);
      if (lightValue !== mirrorValue) {
        mismatches.push({ property: `--${name}`, light: lightValue ?? null, mirror: mirrorValue });
      }
    }
    expect(mismatches).toEqual([]);
  });
});
