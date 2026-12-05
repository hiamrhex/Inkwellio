/**
 * CDP visual-structure check for the shared reader breadcrumb.
 *
 * Requires a migrated, seeded Postgres and a production build:
 *
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:55432/inkwellio \
 *     node apps/web/tests/verify/reader-breadcrumb-cdp.mjs
 *
 * Seed with `pnpm exec tsx apps/web/scripts/seed-editorial.ts` and
 * `pnpm exec tsx apps/web/scripts/seed-topics.ts`.
 *
 * It visits /search, /topics/tactics and the first seeded post on
 * /p/half-space in dark and light at desktop and mobile widths, and asserts:
 *   - the shared .publication-breadcrumb system renders on all three routes,
 *   - each route keeps its own trail with exactly one current, non-link item,
 *   - every trail link is at least 44x44,
 *   - no route-specific inline breadcrumb markup remains,
 *   - there is zero horizontal overflow.
 */
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:net";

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

const ROUTES = [
  {
    label: "search",
    path: "/search",
    trail: "Home/Topics/Search",
  },
  {
    label: "topic",
    path: "/topics/tactics",
    trail: "Home/Topics/Tactics",
  },
  {
    label: "post",
    path: "/p/half-space/the-pressing-trap-that-never-closed",
    trail: "Home/@half-space/The pressing trap that never closed",
  },
];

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
  const listeners = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method && listeners.has(msg.method)) {
      for (const fn of listeners.get(msg.method)) fn(msg.params, msg.sessionId);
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
          "reader-breadcrumb-secret-value-0123456789",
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
    const doc = document.documentElement;
    const nav = document.querySelector(".publication-breadcrumb");
    const items = nav
      ? [...nav.querySelectorAll('a[href], [aria-current="page"]')].map((el) => {
          const s = cs(el);
          const r = el.getBoundingClientRect();
          return {
            text: (el.textContent || "").trim(),
            tag: el.tagName,
            cls: String(el.className || ""),
            current: el.getAttribute("aria-current") === "page",
            color: s.color,
            fontFamily: s.fontFamily,
            fontWeight: s.fontWeight,
            w: Math.round(r.width),
            h: Math.round(r.height),
          };
        })
      : [];

    const allBreadcrumbNavs = [...document.querySelectorAll('nav[aria-label="Breadcrumb"]')];
    const inlineBreadcrumbs = allBreadcrumbNavs.filter(
      (n) => !n.classList.contains("publication-breadcrumb"),
    ).length;

    return {
      theme: doc.getAttribute("data-theme"),
      overflowPx:
        Math.max(doc.scrollWidth, document.body.scrollWidth) - window.innerWidth,
      breadcrumbText: nav ? (nav.textContent || "").replace(/\\s+/g, " ").trim() : null,
      navCls: nav ? String(nav.className || "") : null,
      sepCount: nav ? nav.querySelectorAll(".publication-breadcrumb-sep").length : 0,
      linkCount: nav ? nav.querySelectorAll(".publication-breadcrumb-link").length : 0,
      currentCount: nav ? nav.querySelectorAll(".publication-breadcrumb-current").length : 0,
      inlineBreadcrumbs,
      items,
    };
  })()`;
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
  assertCond(
    m.navCls === "publication-breadcrumb",
    `${prefix}: shared breadcrumb nav class`,
    m.navCls,
  );
  assertCond(m.inlineBreadcrumbs === 0, `${prefix}: no inline breadcrumb markup`, m.inlineBreadcrumbs);
  assertCond(m.sepCount === 2, `${prefix}: two shared separators`, m.sepCount);
  assertCond(m.linkCount === 2, `${prefix}: two shared trail links`, m.linkCount);
  assertCond(m.currentCount === 1, `${prefix}: one shared current item`, m.currentCount);

  const items = m.items;
  const current = items.find((i) => i.current) || null;
  const links = items.filter((i) => !i.current);

  assertCond(
    m.breadcrumbText === route.trail,
    `${prefix}: keeps its own trail`,
    { expected: route.trail, actual: m.breadcrumbText },
  );
  assertCond(
    items.length === 3 && current === items[items.length - 1],
    `${prefix}: the last item is the current one`,
    items.map((i) => ({ text: i.text, current: i.current })),
  );
  assertCond(
    current?.tag === "SPAN" && current?.cls.includes("publication-breadcrumb-current"),
    `${prefix}: current item is a non-link span`,
    current,
  );
  assertCond(
    links.length === 2 &&
      links.every((i) => i.tag === "A" && i.cls.includes("publication-breadcrumb-link")),
    `${prefix}: earlier items are shared links`,
    links.map((i) => ({ tag: i.tag, cls: i.cls, text: i.text })),
  );
  assertCond(
    links.every((i) => i.w >= 44 && i.h >= 44),
    `${prefix}: trail links stay >= 44x44`,
    links.map((i) => ({ text: i.text, w: i.w, h: i.h })),
  );
  const linkColors = [...new Set(links.map((i) => i.color))];
  assertCond(
    linkColors.length === 1 && current?.color !== linkColors[0],
    `${prefix}: trail recedes, current is dominant`,
    { linkColors, currentColor: current?.color },
  );
  assertCond(
    current?.fontFamily === links[0]?.fontFamily,
    `${prefix}: one typeface for the whole trail`,
    { current: current?.fontFamily, link: links[0]?.fontFamily },
  );

  const shot = await cdp.call("Page.captureScreenshot", { format: "png" }, page.sessionId);
  const file = `reader-breadcrumb-${route.label}-${viewport.label.toLowerCase()}-${theme}.png`;
  fs.writeFileSync(path.join(LOG_DIR, file), Buffer.from(shot.data, "base64"));
  console.log(`  saved .logs/${file}`);
  await page.close();
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required (migrated + seeded; see file header)");
  }
  const port = await freePort();
  const cdpPort = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const profileDir = path.join(LOG_DIR, `chrome-reader-breadcrumb-${cdpPort}`);
  const server = await startServer(port);
  let chrome = null;
  try {
    const cookie = await signIn(base);
    console.log(`sign-in ok: cookie=${cookie.name} set=true`);
    const started = await startChrome(cdpPort, profileDir, port);
    chrome = started.proc;
    const cdp = makeCdp(started.wsUrl);
    try {
      const viewports = [
        { label: "Desktop", width: 1440, height: 900, dpr: 1, mobile: false },
        { label: "Mobile", width: 390, height: 844, dpr: 2, mobile: true },
      ];
      for (const theme of ["dark", "light"]) {
        for (const viewport of viewports) {
          for (const route of ROUTES) {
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
