/**
 * CDP computed-font check for the section 8 publication-name and display-heading
 * decisions.
 *
 * Requires a migrated, seeded Postgres and a production build:
 *
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:55432/inkwellio \
 *     node apps/web/tests/verify/reader-type-cdp.mjs
 *
 * It visits the reachable affected routes in dark and light at desktop and
 * mobile widths and asserts the browser's computed font-family:
 *   - /feed            .feed-publication        -> IBM Plex Mono
 *   - /p/<handle>/<s>  post byline link         -> IBM Plex Mono
 *   - /dashboard       .workspace-pub-meta      -> IBM Plex Mono
 *   - /studio/<id>     .studio-topbar-status    -> IBM Plex Mono
 *   - /settings/privacy publication-name <p>    -> IBM Plex Mono
 *   - /settings/privacy page h1                 -> Instrument Serif
 *   - /<missing path>   page h1                 -> Instrument Serif
 *
 * It also re-checks the display/reading/UI roles on the same routes (feed card
 * title, post h1, editorial body, dashboard post title, studio title input) so
 * a fix here cannot quietly regress the type system, plus zero overflow.
 *
 * The state-only display headings (dashboard onboarding, erased state, studio
 * trash, the three temporary-unavailable branches and the route error boundary)
 * have no seedable browser state. They are covered by the source/render guard
 * in tests/publication-name-type.test.ts; this script covers every route state
 * a seeded account can actually render.
 */
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:net";
import pg from "pg";

const CHROME_PATH =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");
const WEB_DIR = path.join(REPO_ROOT, "apps/web");
const NEXT_BIN = path.join(REPO_ROOT, "node_modules/next/dist/bin/next");
const LOG_DIR = path.join(REPO_ROOT, ".logs");
fs.mkdirSync(LOG_DIR, { recursive: true });

const VIEWER = {
  email: "seed-fulltime@inkwellio.local",
  password: "bright green matchday notebook 2026",
};
const POST_PUBLICATION = "half-space";
const POST_SLUG = "the-pressing-trap-that-never-closed";

const MONO = /IBM Plex Mono/i;
const DISPLAY = /Instrument Serif/i;
const READING = /Newsreader/i;
const UI_SANS = /IBM Plex Sans/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const failures = [];
function assertCond(cond, label, detail) {
  if (!cond) {
    failures.push({ label, detail });
    console.error(`  [FAIL] ${label}:`, JSON.stringify(detail));
  } else {
    console.log(`  [PASS] ${label}:`, JSON.stringify(detail));
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const addr = s.address();
      if (!addr || typeof addr === "string") {
        s.close();
        reject(new Error("Port lookup failed"));
        return;
      }
      s.close(() => resolve(addr.port));
    });
  });
}

function makeCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let nextId = 1;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });
  const ready = new Promise((r) => ws.addEventListener("open", r));
  const call = async (method, params = {}, sessionId = undefined) => {
    await ready;
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      const payload = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      ws.send(JSON.stringify(payload));
    });
  };
  return { ws, call };
}

async function startServer(port) {
  const proc = spawn(
    process.execPath,
    [NEXT_BIN, "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      cwd: WEB_DIR,
      env: {
        ...process.env,
        NODE_ENV: "production",
        DATABASE_URL: process.env.DATABASE_URL,
        BETTER_AUTH_SECRET:
          process.env.BETTER_AUTH_SECRET ||
          "reader-type-secret-value-0123456789",
        BETTER_AUTH_URL: `http://127.0.0.1:${port}`,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  proc.stderr.on("data", () => {});
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`);
      if (r.ok) return proc;
    } catch {}
    await sleep(200);
  }
  throw new Error("Next server failed to become healthy");
}

async function startChrome(cdpPort, profileDir, appPort) {
  fs.rmSync(profileDir, { recursive: true, force: true });
  const proc = spawn(
    CHROME_PATH,
    [
      "--headless=new",
      `--unsafely-treat-insecure-origin-as-secure=http://127.0.0.1:${appPort}`,
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profileDir}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
      const v = await res.json();
      if (v?.webSocketDebuggerUrl) return { proc, wsUrl: v.webSocketDebuggerUrl };
    } catch {}
    await sleep(200);
  }
  throw new Error("Chrome CDP endpoint failed to start");
}

async function openPage(cdp, opts = {}) {
  const { browserContextId } = await cdp.call("Target.createBrowserContext", {});
  const { targetId } = await cdp.call("Target.createTarget", {
    url: "about:blank",
    browserContextId,
  });
  const { sessionId } = await cdp.call("Target.attachToTarget", {
    targetId,
    flatten: true,
  });
  await cdp.call("Page.enable", {}, sessionId);
  await cdp.call("Runtime.enable", {}, sessionId);
  await cdp.call("Network.enable", {}, sessionId);
  await cdp.call(
    "Emulation.setDeviceMetricsOverride",
    {
      width: opts.width,
      height: opts.height,
      deviceScaleFactor: opts.dpr || 1,
      mobile: !!opts.mobile,
    },
    sessionId,
  );
  await cdp.call(
    "Page.addScriptToEvaluateOnNewDocument",
    {
      source: `try { localStorage.setItem("inkwellio-theme", ${JSON.stringify(opts.theme || "dark")}); } catch {}`,
    },
    sessionId,
  );

  const evalFn = async (expr) => {
    const r = await cdp.call(
      "Runtime.evaluate",
      { expression: expr, awaitPromise: true, returnByValue: true },
      sessionId,
    );
    if (r.exceptionDetails) {
      throw new Error(`Eval error: ${r.exceptionDetails.text}`);
    }
    return r.result?.value;
  };
  const waitComplete = async () => {
    for (let i = 0; i < 120; i++) {
      if ((await evalFn("document.readyState")) === "complete") break;
      await sleep(100);
    }
  };
  const close = () => cdp.call("Target.disposeBrowserContext", { browserContextId }).catch(() => {});
  return { sessionId, evalFn, waitComplete, close };
}

async function signIn(base) {
  const res = await fetch(`${base}/api/auth/sign-in/email`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      origin: base,
      referer: `${base}/sign-in`,
    },
    body: JSON.stringify({ email: VIEWER.email, password: VIEWER.password }),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  const rawCookies =
    typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  if (res.status !== 200 || rawCookies.length === 0) {
    throw new Error(
      `sign-in failed: status=${res.status} cookies=${rawCookies.length} body=${text.slice(0, 120)}`,
    );
  }
  const [pair] = rawCookies[0].split(";");
  const eq = pair.indexOf("=");
  return { name: pair.slice(0, eq), value: pair.slice(eq + 1) };
}

async function setCookie(cdp, sessionId, base, cookie) {
  const result = await cdp.call(
    "Network.setCookie",
    {
      name: cookie.name,
      value: cookie.value,
      url: base,
      path: "/",
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
    },
    sessionId,
  );
  if (result?.success === false) {
    throw new Error(`cookie rejected: ${cookie.name}`);
  }
}

function measureScript() {
  return `(() => {
    const cs = (el) => getComputedStyle(el);
    const pick = (sel, text) => {
      const els = [...document.querySelectorAll(sel)];
      const el = text ? els.find((e) => (e.textContent || "").includes(text)) : els[0];
      if (!el) return null;
      return {
        text: (el.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 80),
        family: cs(el).fontFamily,
        size: cs(el).fontSize,
        weight: cs(el).fontWeight,
      };
    };
    const doc = document.documentElement;
    return {
      theme: doc.getAttribute("data-theme"),
      overflowPx:
        Math.max(doc.scrollWidth, document.body.scrollWidth) - window.innerWidth,
      feedPublication: pick(".feed-publication"),
      feedTitle: pick(".feed-card-title"),
      feedExcerpt: pick(".feed-excerpt"),
      postByline: pick("article header a[href^='/@']"),
      postTitle: pick("article h1"),
      postBody: pick(".editorial-reading p"),
      dashboardMeta: pick(".workspace-pub-meta > span"),
      dashboardTitle: pick(".workspace-page-title"),
      dashboardPostTitle: pick(".ghost-post-title"),
      studioStatus: pick(".studio-topbar-status"),
      studioTitle: pick(".studio-title-input"),
      settingsPublication: pick("main p.font-mono", "Full Time Notes"),
      settingsH1: pick("main h1"),
      pageH1: pick("main h1"),
    };
  })()`;
}

function checkFamilies(label, m, expectations) {
  for (const [key, matcher, role] of expectations) {
    const value = m[key];
    assertCond(Boolean(value), `${label}: ${key} renders`, value);
    if (!value) continue;
    assertCond(matcher.test(value.family), `${label}: ${key} is ${role}`, value.family);
  }
}

async function runCase(cdp, base, cookie, route, viewport, theme) {
  const label = `${route.label} · ${viewport.label} · ${theme}`;
  console.log(`\n=== ${label} ===`);
  const page = await openPage(cdp, { ...viewport, theme });
  await setCookie(cdp, page.sessionId, base, cookie);
  await cdp.call("Page.navigate", { url: `${base}${route.path}` }, page.sessionId);
  await page.waitComplete();
  await sleep(500);

  const m = await page.evalFn(measureScript());
  const prefix = `${route.label} ${viewport.label} ${theme}`;

  assertCond(m.theme === theme, `${prefix}: theme applied`, m.theme);
  assertCond(m.overflowPx <= 1, `${prefix}: zero horizontal overflow`, `${m.overflowPx}px`);
  if (route.expectations) checkFamilies(prefix, m, route.expectations);

  const shot = await cdp.call("Page.captureScreenshot", { format: "png" }, page.sessionId);
  const file = `reader-type-${route.label}-${viewport.label.toLowerCase()}-${theme}.png`;
  fs.writeFileSync(path.join(LOG_DIR, file), Buffer.from(shot.data, "base64"));
  console.log(`  saved .logs/${file}`);
  await page.close();
}

async function studioPostId() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  try {
    const res = await pool.query(
      `select p.id
         from posts p
         join publications pub on pub.id = p.publication_id
        where pub.slug = $1 and p.slug = $2
        limit 1`,
      ["full-time-notes", "away-day-at-the-rainy-ground"],
    );
    if (res.rowCount === 0) throw new Error("seeded studio post not found");
    return res.rows[0].id;
  } finally {
    await pool.end();
  }
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required (migrated + seeded; see file header)");
  }
  const postId = await studioPostId();
  const port = await freePort();
  const cdpPort = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const profileDir = path.join(LOG_DIR, `chrome-reader-type-${cdpPort}`);
  const server = await startServer(port);
  let chrome = null;
  try {
    const cookie = await signIn(base);
    console.log(`sign-in ok: cookie=${cookie.name} set=true`);
    const started = await startChrome(cdpPort, profileDir, port);
    chrome = started.proc;
    const cdp = makeCdp(started.wsUrl);
    try {
      const routes = [
        {
          label: "feed",
          path: "/feed",
          expectations: [
            ["feedPublication", MONO, "IBM Plex Mono"],
            ["feedTitle", READING, "Newsreader"],
            ["feedExcerpt", READING, "Newsreader"],
          ],
        },
        {
          label: "post",
          path: `/p/${POST_PUBLICATION}/${POST_SLUG}`,
          expectations: [
            ["postByline", MONO, "IBM Plex Mono"],
            ["postTitle", DISPLAY, "Instrument Serif"],
            ["postBody", READING, "Newsreader"],
          ],
        },
        {
          label: "dashboard",
          path: "/dashboard",
          expectations: [
            ["dashboardMeta", MONO, "IBM Plex Mono"],
            ["dashboardTitle", UI_SANS, "IBM Plex Sans"],
            ["dashboardPostTitle", UI_SANS, "IBM Plex Sans"],
          ],
        },
        {
          label: "studio",
          path: `/studio/${postId}`,
          expectations: [
            ["studioStatus", MONO, "IBM Plex Mono"],
            ["studioTitle", DISPLAY, "Instrument Serif"],
          ],
        },
        {
          label: "settings",
          path: "/settings/privacy",
          expectations: [
            ["settingsPublication", MONO, "IBM Plex Mono"],
            ["settingsH1", DISPLAY, "Instrument Serif"],
          ],
        },
        {
          label: "not-found",
          path: "/heading-check-missing-route",
          expectations: [["pageH1", DISPLAY, "Instrument Serif"]],
        },
      ];
      const viewports = [
        { label: "Desktop", width: 1440, height: 900, dpr: 1, mobile: false },
        { label: "Mobile", width: 390, height: 844, dpr: 2, mobile: true },
      ];
      for (const theme of ["dark", "light"]) {
        for (const viewport of viewports) {
          for (const route of routes) {
            await runCase(cdp, base, cookie, route, viewport, theme);
          }
        }
      }
    } finally {
      try { cdp.ws.close(); } catch {}
    }
  } finally {
    if (chrome) {
      try { execSync(`taskkill /F /T /PID ${chrome.pid}`, { stdio: "ignore" }); } catch {}
    }
    try { execSync(`taskkill /F /T /PID ${server.pid}`, { stdio: "ignore" }); } catch {}
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
  }
  console.log(`\n=== SUMMARY: ${failures.length} FAILURES ===`);
  if (failures.length > 0) {
    console.error(failures);
    process.exitCode = 1;
  }
}

await main();
