import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as parse5 from "parse5";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Rendered-DOM guard for the routes that sit in front of the product.
 *
 * A source-level test can only prove a string exists somewhere in a file. This
 * test starts the real production build, renders `/`, `/sign-in` and
 * `/sign-up`, normalises the HTML, and compares it with committed baselines.
 * Any accidental visible copy, markup, attribute, or link change on these
 * routes fails the gate.
 *
 * Normalisation removes only build/runtime noise:
 *   - comments, `<script>`, `<link>` and `<style>` nodes (asset names, RSC
 *     payloads, inline bootstraps);
 *   - `nonce` attributes;
 *   - the Turbopack hashes on `next/font` class names, which are replaced in
 *     first-seen order so the same document produces the same snapshot on
 *     Windows and Linux.
 * The serialised tree is then split between adjacent tags, one tag fragment
 * per line, so a baseline diff points at the exact element that changed.
 *
 * Layout of this test file: the production server starts once in `beforeAll`.
 * Nothing here contacts the database; the server gets a throwaway auth secret
 * and its own loopback URL so it needs no real environment.
 *
 * Intentional copy or markup changes: run
 *   UPDATE_LANDING_AUTH_DOM=1 pnpm exec vitest run apps/web/tests/landing-auth-dom-guard.test.ts
 * from the repository root, review the fixture diff, and commit it with the
 * change. Do not set that variable in CI.
 */

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const webDir = path.join(repoRoot, "apps", "web");
const nextBin = path.join(repoRoot, "node_modules", "next", "dist", "bin", "next");
const fixturesDir = path.join(
  repoRoot,
  "apps",
  "web",
  "tests",
  "fixtures",
  "landing-auth-dom",
);

const ROUTES = [
  { pathname: "/", fixture: "root.html" },
  { pathname: "/sign-in", fixture: "sign-in.html" },
  { pathname: "/sign-up", fixture: "sign-up.html" },
] as const;

const UPDATE_BASELINE = process.env.UPDATE_LANDING_AUTH_DOM === "1";
const DROPPED_TAGS = new Set(["link", "script", "style"]);
const FONT_CLASS_TOKEN = /^([A-Za-z0-9_-]{6})_(variable|className)$/;
const TEST_AUTH_SECRET = "landing-auth-dom-guard-secret-0123456789";
const START_TIMEOUT_MS = 60_000;

type HtmlNode = parse5.DefaultTreeAdapterMap["node"];

function normalizeFontClasses(
  value: string,
  fontClasses: Map<string, string>,
): string {
  return value
    .split(/(\s+)/)
    .map((part) => {
      const match = FONT_CLASS_TOKEN.exec(part);
      if (match === null) {
        return part;
      }
      const [, hash, suffix] = match;
      const token = `${hash}_${suffix}`;
      let stable = fontClasses.get(token);
      if (stable === undefined) {
        stable = `next-font-${fontClasses.size + 1}_${suffix}`;
        fontClasses.set(token, stable);
      }
      return stable;
    })
    .join("");
}

function normalizeHtml(rawHtml: string): string {
  const document = parse5.parse(rawHtml);
  const fontClasses = new Map<string, string>();

  const prune = (node: HtmlNode): void => {
    if (!("childNodes" in node)) {
      return;
    }

    node.childNodes = node.childNodes.filter((child) => {
      if (child.nodeName === "#comment") {
        return false;
      }
      if ("tagName" in child && DROPPED_TAGS.has(child.tagName.toLowerCase())) {
        return false;
      }
      return true;
    });

    for (const child of node.childNodes) {
      if ("tagName" in child) {
        child.attrs = child.attrs
          .filter((attr) => attr.name.toLowerCase() !== "nonce")
          .map((attr) =>
            attr.name.toLowerCase() === "class"
              ? { ...attr, value: normalizeFontClasses(attr.value, fontClasses) }
              : attr,
          );
        if ("content" in child) {
          prune(child.content);
        }
      }
      prune(child);
    }
  };

  prune(document);
  return parse5.serialize(document);
}

/** One tag fragment per line; reading the fixture reverses this exactly. */
function snapshotLines(canonicalHtml: string): string[] {
  return canonicalHtml.replaceAll("><", ">\n<").split("\n");
}

function readBaseline(fixture: string): string[] {
  const raw = readFileSync(path.join(fixturesDir, fixture), "utf8").replaceAll(
    "\r\n",
    "\n",
  );
  return (raw.endsWith("\n") ? raw.slice(0, -1) : raw).split("\n");
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      if (address === null || typeof address === "string") {
        probe.close();
        reject(new Error("could not reserve a port"));
        return;
      }
      const { port } = address;
      probe.close(() => resolve(port));
    });
  });
}

let server: ChildProcess | undefined;
let baseUrl = "";
let startupLog = "";

async function waitUntilServing(url: string): Promise<void> {
  const deadline = Date.now() + START_TIMEOUT_MS;

  while (Date.now() < deadline) {
    if (server?.exitCode !== null && server?.exitCode !== undefined) {
      throw new Error(
        `next start exited with ${server.exitCode} before serving.\n${startupLog}`,
      );
    }
    try {
      const response = await fetch(`${url}/health`);
      if (response.ok) {
        return;
      }
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(
    `next start did not answer within ${START_TIMEOUT_MS} ms.\n${startupLog}`,
  );
}

function stopServer(): void {
  if (server?.pid === undefined) {
    return;
  }
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], {
      stdio: "ignore",
    });
  } else {
    server.kill("SIGTERM");
  }
  server = undefined;
}

describe("landing and auth routes keep their rendered DOM", () => {
  beforeAll(async () => {
    if (!existsSync(path.join(webDir, ".next", "BUILD_ID"))) {
      throw new Error(
        "apps/web/.next is missing. The gate builds before it tests; run `pnpm check`, not `vitest` alone.",
      );
    }

    const port = await freePort();
    baseUrl = `http://127.0.0.1:${port}`;

    server = spawn(
      process.execPath,
      [nextBin, "start", "-H", "127.0.0.1", "-p", String(port)],
      {
        cwd: webDir,
        env: {
          ...process.env,
          NODE_ENV: "production",
          BETTER_AUTH_SECRET: TEST_AUTH_SECRET,
          BETTER_AUTH_URL: baseUrl,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    const capture = (chunk: Buffer) => {
      startupLog += chunk.toString();
    };
    server.stdout?.on("data", capture);
    server.stderr?.on("data", capture);

    await waitUntilServing(baseUrl);
  }, START_TIMEOUT_MS + 15_000);

  afterAll(() => {
    stopServer();
  });

  for (const route of ROUTES) {
    it(`${route.pathname} matches its committed normalised DOM baseline`, async () => {
      const response = await fetch(`${baseUrl}${route.pathname}`, {
        redirect: "manual",
      });
      expect(
        response.status,
        `${route.pathname} must answer 200 in place, not redirect`,
      ).toBe(200);
      expect(response.headers.get("content-type") ?? "").toContain("text/html");

      const actualLines = snapshotLines(normalizeHtml(await response.text()));
      const baselinePath = path.join(fixturesDir, route.fixture);

      if (UPDATE_BASELINE) {
        mkdirSync(fixturesDir, { recursive: true });
        writeFileSync(baselinePath, `${actualLines.join("\n")}\n`, "utf8");
      } else if (!existsSync(baselinePath)) {
        throw new Error(
          `Missing committed baseline ${path.relative(repoRoot, baselinePath)}. ` +
            "Regenerate it with UPDATE_LANDING_AUTH_DOM=1 as described in this file, then commit the fixture.",
        );
      }

      expect(
        actualLines,
        `${route.pathname} rendered DOM differs from ${path.relative(repoRoot, baselinePath)}`,
      ).toEqual(readBaseline(route.fixture));
    });
  }
});
