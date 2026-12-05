/**
 * CDP visual-structure check for the publication page (`/p/<handle>`).
 *
 * Requires a migrated, seeded Postgres and a production build:
 *
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:55432/inkwellio \
 *     node apps/web/tests/verify/publication-cdp.mjs
 *
 * Seed with `pnpm exec tsx apps/web/scripts/seed-editorial.ts`. The script
 * signs in as a seeded reader who does NOT own the viewed publication, so the
 * Follow button and follower count are rendered exactly as a reader sees them.
 *
 * It asserts, in dark and light at desktop and mobile widths:
 *   - section labels and page text are not all-caps (existing badges excepted),
 *   - the breadcrumb has exactly one visually dominant item,
 *   - every interactive target is at least 44x44,
 *   - there is zero horizontal overflow,
 *   - the masthead, meta row and hairline post list have the intended shape.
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

const VIEW_HANDLE = "half-space";
const VIEWER = {
  email: "seed-fulltime@inkwellio.local",
  password: "bright green matchday notebook 2026",
};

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
          "publication-cdp-secret-value-0123456789",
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
  const cookies =
    typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  if (res.status !== 200 || cookies.length === 0) {
    throw new Error(`sign-in failed: status=${res.status} cookies=${cookies.length} body=${text.slice(0, 120)}`);
  }
  const [pair] = cookies[0].split(";");
  const eq = pair.indexOf("=");
  return {
    name: pair.slice(0, eq),
    value: pair.slice(eq + 1),
    raw: cookies[0],
    body: text.slice(0, 200),
  };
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
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const s = cs(el);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) !== 0;
    };
    const doc = document.documentElement;

    const uppercase = [];
    for (const el of document.querySelectorAll("body *")) {
      if (!visible(el)) continue;
      const ownText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === 3)
        .map((n) => (n.textContent || "").trim())
        .join(" ")
        .trim();
      if (ownText.length === 0) continue;
      const s = cs(el);
      const screams = s.textTransform === "uppercase";
      if (screams) {
        uppercase.push({
          text: ownText.slice(0, 60),
          cls: String(el.className || "").slice(0, 80),
          tag: el.tagName,
        });
      }
    }

    const bc = document.querySelector(".publication-breadcrumb");
    const bcItems = bc
      ? [...bc.querySelectorAll("a[href], [aria-current]")].map((el) => {
          const s = cs(el);
          const r = el.getBoundingClientRect();
          return {
            text: (el.textContent || "").trim(),
            current: el.getAttribute("aria-current") === "page",
            color: s.color,
            fontSize: Math.round(parseFloat(s.fontSize) * 10) / 10,
            fontWeight: s.fontWeight,
            w: Math.round(r.width),
            h: Math.round(r.height),
          };
        })
      : [];
    const bcLinks = bcItems.filter((i) => !i.current);
    const bcCurrent = bcItems.find((i) => i.current) || null;
    const breadcrumb = {
      text: bc ? (bc.textContent || "").replace(/\\s+/g, " ").trim() : null,
      items: bcItems,
      linkColors: [...new Set(bcLinks.map((i) => i.color))],
      dominantCount: bcCurrent
        ? bcItems.filter((i) => i.color === bcCurrent.color).length
        : 0,
    };

    const targets = [...document.querySelectorAll("a[href], button, [role='button'], input, select, textarea")]
      .filter((el) => !el.closest(".skip-link") && visible(el))
      .map((el) => {
        const r = el.getBoundingClientRect();
        return {
          tag: el.tagName,
          cls: String(el.className || "").slice(0, 60),
          text: (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 40),
          w: Math.round(r.width),
          h: Math.round(r.height),
        };
      });
    const smallTargets = targets.filter((t) => t.w < 44 || t.h < 44);

    const shell = document.querySelector(".workspace-shell");
    const sidebar = document.querySelector(".workspace-sidebar");
    const navLabels = [...document.querySelectorAll(".workspace-nav-label")].map((el) => {
      const s = cs(el);
      return {
        text: (el.textContent || "").trim(),
        transform: s.textTransform,
        letterSpacing: s.letterSpacing,
        fontSize: Math.round(parseFloat(s.fontSize) * 10) / 10,
        color: s.color,
      };
    });

    const mastheadTitle = document.querySelector(".publication-masthead-title");
    const mastheadMeta = document.querySelector(".publication-masthead-meta");
    const handle = document.querySelector(".publication-masthead-handle");
    const follow = document.querySelector(".follow-button, .follow-quiet");
    const followCount = document.querySelector(".follow-count");
    const metaBoxes = [handle, follow, followCount]
      .filter(Boolean)
      .map((el) => el.getBoundingClientRect());
    const masthead = {
      title: mastheadTitle ? (mastheadTitle.textContent || "").trim() : null,
      titleFont: mastheadTitle ? Math.round(parseFloat(cs(mastheadTitle).fontSize) * 10) / 10 : null,
      titleFamily: mastheadTitle ? cs(mastheadTitle).fontFamily : null,
      titleTop: mastheadTitle ? Math.round(mastheadTitle.getBoundingClientRect().top) : null,
      metaTop: mastheadMeta ? Math.round(mastheadMeta.getBoundingClientRect().top) : null,
      metaRowTops: metaBoxes.map((r) => Math.round(r.top)),
      metaRowSpread: metaBoxes.length > 1
        ? Math.round(Math.max(...metaBoxes.map((r) => r.top)) - Math.min(...metaBoxes.map((r) => r.top)))
        : 0,
      hasFollow: Boolean(follow),
      hasFollowerCount: Boolean(followCount),
      followerText: followCount ? (followCount.textContent || "").trim() : null,
      containsHandle: mastheadMeta ? (mastheadMeta.textContent || "").includes("@${VIEW_HANDLE}") : false,
    };

    const postList = document.querySelector(".publication-post-list");
    const items = [...document.querySelectorAll(".publication-post-item")].map((li) => {
      const date = li.querySelector(".publication-post-date");
      const title = li.querySelector(".publication-post-title");
      const s = cs(li);
      const dr = date ? date.getBoundingClientRect() : null;
      const tr = title ? title.getBoundingClientRect() : null;
      return {
        borderBottom: s.borderBottomWidth + " " + s.borderBottomStyle,
        background: s.backgroundColor,
        hasDateFirst: li.firstElementChild === date,
        dateText: date ? (date.textContent || "").trim() : null,
        dateFont: date ? Math.round(parseFloat(cs(date).fontSize) * 10) / 10 : null,
        dateWidth: dr ? Math.round(dr.width) : null,
        dateTop: dr ? Math.round(dr.top) : null,
        dateBottom: dr ? Math.round(dr.bottom) : null,
        titleText: title ? (title.textContent || "").trim() : null,
        titleFont: title ? Math.round(parseFloat(cs(title).fontSize) * 10) / 10 : null,
        titleColor: title ? cs(title).color : null,
        titleLeft: tr ? Math.round(tr.left) : null,
        titleTop: tr ? Math.round(tr.top) : null,
      };
    });

    return {
      theme: doc.getAttribute("data-theme"),
      width: window.innerWidth,
      height: window.innerHeight,
      overflowPx: Math.max(doc.scrollWidth, document.body.scrollWidth) - window.innerWidth,
      uppercase,
      breadcrumb,
      targets: targets.length,
      smallTargets,
      shell: Boolean(shell),
      sidebar: Boolean(sidebar),
      navLabels,
      masthead,
      postList: Boolean(postList),
      posts: items,
      mastheadColor: mastheadTitle ? cs(mastheadTitle).color : null,
    };
  })()`;
}

async function runCase(cdp, base, cookie, viewport, theme) {
  console.log(`\n=== ${viewport.label} · ${theme} ===`);
  const page = await openPage(cdp, { ...viewport, theme });
  await setCookie(cdp, page.sessionId, base, cookie);
  await cdp.call("Page.navigate", { url: `${base}/p/${VIEW_HANDLE}` }, page.sessionId);
  await page.waitComplete();
  await sleep(500);

  const sessionCheck = await page.evalFn(
    `fetch("/api/auth/get-session?disableRefresh=true", { credentials: "same-origin" }).then((r) => r.json()).then((j) => Boolean(j && j.user))`,
  );
  assertCond(sessionCheck === true, "signed-in session is active in the browser", sessionCheck);

  const m = await page.evalFn(measureScript());
  const prefix = `${viewport.label} ${theme}`;

  assertCond(m.theme === theme, `${prefix}: theme applied`, m.theme);
  assertCond(m.overflowPx <= 1, `${prefix}: zero horizontal overflow`, `${m.overflowPx}px`);
  assertCond(m.shell && m.sidebar, `${prefix}: workspace shell + sidebar render`, { shell: m.shell, sidebar: m.sidebar });

  const nonBadgeUppercase = m.uppercase.filter((u) => !/post-lock-badge/.test(u.cls));
  assertCond(
    nonBadgeUppercase.length === 0,
    `${prefix}: no all-caps text except the pre-existing lock badge`,
    { uppercase: m.uppercase, offending: nonBadgeUppercase },
  );

  const labelsOk =
    m.navLabels.length === 2 &&
    m.navLabels[0].text === "Reading" &&
    m.navLabels[1].text === "Writing" &&
    m.navLabels.every((l) => l.transform === "none" && l.letterSpacing === "normal" && l.fontSize <= 13);
  assertCond(labelsOk, `${prefix}: Reading/Writing are sentence case, not tracked capitals`, m.navLabels);

  const bc = m.breadcrumb;
  const bcOk =
    bc.items.length === 3 &&
    bc.dominantCount === 1 &&
    bc.linkColors.length === 1 &&
    bc.items.find((i) => i.current)?.color !== bc.linkColors[0] &&
    bc.items.every((i) => i.current || (i.w >= 44 && i.h >= 44));
  assertCond(bcOk, `${prefix}: breadcrumb is one quiet line with a single dominant item`, bc);

  assertCond(
    m.smallTargets.length === 0,
    `${prefix}: every interactive target is >= 44x44`,
    m.smallTargets,
  );

  const mast = m.masthead;
  const mastOk =
    mast.title === "Half Space" &&
    mast.titleFont >= 28 &&
    /serif|Georgia|Times|Instrument/i.test(mast.titleFamily || "") &&
    mast.hasFollow &&
    mast.hasFollowerCount &&
    mast.containsHandle &&
    mast.metaRowSpread <= 16;
  assertCond(mastOk, `${prefix}: serif masthead with one compact meta row`, mast);

  const posts = m.posts;
  const dateWidths = [...new Set(posts.map((p) => p.dateWidth))];
  const gridOk =
    m.postList &&
    posts.length >= 3 &&
    posts.every((p) => p.borderBottom === "1px solid") &&
    posts.every((p) => p.background === "rgba(0, 0, 0, 0)") &&
    posts.every((p) => p.hasDateFirst && p.dateFont < p.titleFont) &&
    posts.every((p) => p.titleFont >= 18 && p.titleColor === m.mastheadColor);
  const layoutOk =
    viewport.mobile
      ? posts.every((p) => p.dateBottom <= p.titleTop + 1)
      : dateWidths.length === 1 && dateWidths[0] >= 112 && dateWidths[0] <= 120;
  assertCond(gridOk, `${prefix}: hairline post list, quiet date, full-weight title`, posts);
  assertCond(layoutOk, `${prefix}: date is a fixed block that recedes`, { dateWidths });

  const shot = await cdp.call("Page.captureScreenshot", { format: "png" }, page.sessionId);
  const file = `publication-${viewport.label.toLowerCase()}-${theme}.png`;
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
  const profileDir = path.join(LOG_DIR, `chrome-publication-${cdpPort}`);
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
          await runCase(cdp, base, cookie, viewport, theme);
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
