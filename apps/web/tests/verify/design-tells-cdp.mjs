/**
 * CDP verification for the card-radius and tell-removal rules.
 *
 * Requires a migrated, seeded Postgres and a production build:
 *
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:55432/inkwellio \
 *     node apps/web/tests/verify/design-tells-cdp.mjs
 *
 * Set `CDP_ROUTES=studio,post` to run only the named routes (comma-separated);
 * unset runs every route.
 *
 * Across every affected route, in dark and light, at desktop and mobile:
 *   - no element renders `text-transform: uppercase` outside
 *     .post-lock-badge / .post-gate-badge;
 *   - .feed-eyebrow, .feed-lock-badge and .feed-tune-legend are sentence case;
 *   - no metadata row contains U+00B7 (·) or U+2014 (—);
 *   - no link or button label contains U+2192 (→) or U+2190 (←);
 *   - every matching card has a computed 16px border radius;
 *   - on /feed, the date is a fixed 4rem marker left of the body, the date and
 *     publication share the mono face, the title is display-face at >= 26px,
 *     the excerpt is reading-face, every feed control is at least 44px, and
 *     the follow, lock and comment-count states stay coherent;
 *   - on the post page, an authored blockquote renders the tactics pull-quote
 *     with a mono label and a low-opacity accent connector, while the header,
 *     breadcrumb and comments stay intact;
 *   - on /studio/[postId], the status line is 11px mono faint with a neutral
 *     dot, the story field owns the viewport on bare canvas, a real edit
 *     autosaves over PUT /draft and reports Saved, preview swaps the textarea
 *     and restores it, and the settings drawer opens as a visible panel with a
 *     reachable Close control and closes on Escape;
 *   - the page has no horizontal overflow.
 *
 * State-only cards that a seeded account cannot render (dashboard onboarding,
 * erased-state settings, the studio trash notice) are covered by the static
 * guard in tests/design-tells-radius.test.ts.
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
const POST_PATH = "/p/half-space/the-pressing-trap-that-never-closed";
const TOPIC_PATH = "/topics/tactics";
const SEARCH_PATH = "/search?q=press";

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
  const listeners = new Set();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
      return;
    }
    if (msg.method) for (const listener of listeners) listener(msg);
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
  const on = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return { ws, call, on };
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
          "design-tells-secret-value-0123456789",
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
    if (r.exceptionDetails) throw new Error(`Eval error: ${r.exceptionDetails.text}`);
    return r.result?.value;
  };
  const waitComplete = async () => {
    for (let i = 0; i < 120; i++) {
      if ((await evalFn("document.readyState")) === "complete") break;
      await sleep(100);
    }
  };
  const close = () =>
    cdp.call("Target.disposeBrowserContext", { browserContextId }).catch(() => {});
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
  if (result?.success === false) throw new Error(`cookie rejected: ${cookie.name}`);
}

const META = /\u00b7|\u2014/;

function measureScript(route) {
  return `(() => {
    const cs = (el) => getComputedStyle(el);
    const all = (sel) => [...document.querySelectorAll(sel)];
    const text = (el) => (el.textContent || "").replace(/\\s+/g, " ").trim();
    const cardSelectors = ${JSON.stringify(route.cards)};
    const metaSelectors = ${JSON.stringify(route.meta)};
    const sentenceSelectors = ${JSON.stringify(route.sentence)};
    const cards = [];
    for (const sel of cardSelectors) {
      for (const el of all(sel)) {
        cards.push({ selector: sel, radius: cs(el).borderRadius, text: text(el).slice(0, 60) });
      }
    }
    const meta = [];
    for (const sel of metaSelectors) {
      for (const el of all(sel)) meta.push({ selector: sel, text: text(el).slice(0, 120) });
    }
    const sentence = sentenceSelectors.map((sel) => {
      const el = all(sel)[0];
      return el
        ? { selector: sel, transform: cs(el).textTransform, text: text(el).slice(0, 60) }
        : { selector: sel, transform: null, text: null };
    });
    const uppercase = all("body *")
      .filter((el) => cs(el).textTransform === "uppercase" && text(el))
      .filter((el) => !el.closest(".post-lock-badge, .post-gate-badge"))
      .map((el) => ({ tag: el.tagName, cls: el.className, text: text(el).slice(0, 60) }));
    const arrows = all("a, button")
      .map((el) => text(el))
      .filter((t) => /[\\u2192\\u2190]/.test(t));
    const feedCard = document.querySelector(".feed-card");
    let feedLayout = null;
    if (feedCard) {
      const marker = feedCard.querySelector(".feed-card-marker");
      const date = feedCard.querySelector(".feed-date");
      const publication = feedCard.querySelector(".feed-publication");
      const title = feedCard.querySelector(".feed-card-title");
      const excerpt = feedCard.querySelector(".feed-excerpt");
      const markerRect = marker ? marker.getBoundingClientRect() : null;
      const titleRect = title ? title.getBoundingClientRect() : null;
      feedLayout = {
        markerWidth: markerRect ? Math.round(markerRect.width) : null,
        markerLeftOfTitle:
          markerRect && titleRect ? markerRect.right <= titleRect.left : null,
        dateFamily: date ? cs(date).fontFamily : null,
        dateSize: date ? parseFloat(cs(date).fontSize) : null,
        dateVariant: date ? cs(date).fontVariantNumeric : null,
        publicationFamily: publication ? cs(publication).fontFamily : null,
        titleFamily: title ? cs(title).fontFamily : null,
        titleSize: title ? parseFloat(cs(title).fontSize) : null,
        titleLineHeight: title ? parseFloat(cs(title).lineHeight) : null,
        excerptFamily: excerpt ? cs(excerpt).fontFamily : null,
      };
    }
    const smallFeedTargets = [];
    for (const el of all(".feed-card a, .feed-card button")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const display = cs(el).display;
      if (el.tagName === "A" && display === "inline") continue;
      if (r.width < 44 || r.height < 44) {
        smallFeedTargets.push({
          tag: el.tagName,
          cls: String(el.className || "").slice(0, 40),
          w: Math.round(r.width),
          h: Math.round(r.height),
        });
      }
    }
    const feedBehavior = feedCard
      ? {
          comments: all(".feed-card .feed-comments").map((el) => text(el)),
          locks: all(".feed-card .feed-lock").map((el) => ({
            badge: text(el.querySelector(".feed-lock-badge")),
            action: text(el.querySelector(".feed-lock-action")),
          })),
          follows: all(".feed-card .feed-follow").map((el) => ({
            pressed: el.getAttribute("aria-pressed"),
            data: el.getAttribute("data-following"),
            label: text(el),
          })),
        }
      : null;
    const pullquote = document.querySelector(".editorial-pullquote");
    const pullquoteLayout = pullquote
      ? (() => {
          const label = pullquote.querySelector(".editorial-pullquote-label");
          const quote = pullquote.querySelector("blockquote");
          const connector = label ? getComputedStyle(label, "::before") : null;
          return {
            label: label ? text(label) : null,
            labelFamily: label ? cs(label).fontFamily : null,
            labelSize: label ? parseFloat(cs(label).fontSize) : null,
            quoteFamily: quote ? cs(quote).fontFamily : null,
            quoteSize: quote ? parseFloat(cs(quote).fontSize) : null,
            quoteStyle: quote ? cs(quote).fontStyle : null,
            connectorWidth: connector ? connector.width : null,
            connectorHeight: connector ? connector.height : null,
            connectorOpacity: connector ? connector.opacity : null,
            connectorTransform: connector ? connector.transform : null,
            connectorColor: connector ? connector.backgroundColor : null,
          };
        })()
      : null;
    const postStructure = document.querySelector("article header")
      ? {
          header: true,
          breadcrumb: Boolean(document.querySelector(".publication-breadcrumb")),
          comments: Boolean(document.querySelector(".comments-section")),
          commentHeading: Boolean(document.querySelector("#comments-heading")),
        }
      : null;
    const smallMainTargets = [];
    for (const el of all("main a, main button, main textarea, main input, main select")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      // Radios and checkboxes are not touch targets; their wrapping label is.
      if (el.tagName === "INPUT" && /^(radio|checkbox)$/.test(el.type)) continue;
      const cls = String(el.className || "");
      // Text links inherit the page's inline-link convention; only explicitly
      // sized links (breadcrumb, min-h-*) count as touch controls here.
      if (
        el.tagName === "A" &&
        !cls.includes("min-h-") &&
        !cls.includes("publication-breadcrumb-link")
      ) {
        continue;
      }
      if (r.width < 44 || r.height < 44) {
        smallMainTargets.push({
          tag: el.tagName,
          cls: cls.slice(0, 40),
          w: Math.round(r.width),
          h: Math.round(r.height),
        });
      }
    }
    const studioSheet = document.querySelector(".studio-writing-sheet");
    const studioLayout = studioSheet
      ? (() => {
          const status = document.querySelector(".studio-topbar-status");
          const dot = document.querySelector(".studio-status-dot");
          const title = document.querySelector(".studio-title-input");
          const body = document.querySelector(".studio-story-textarea");
          const back = document.querySelector(".studio-back-link");
          const inspector = document.querySelector(".studio-inspector-toggle");
          return {
            statusSize: status ? parseFloat(cs(status).fontSize) : null,
            statusFamily: status ? cs(status).fontFamily : null,
            statusText: status ? text(status) : null,
            dotWidth: dot ? Math.round(dot.getBoundingClientRect().width) : null,
            dotOpacity: dot ? cs(dot).opacity : null,
            dotStyle: dot ? dot.getAttribute("style") : null,
            titleFamily: title ? cs(title).fontFamily : null,
            bodyFamily: body ? cs(body).fontFamily : null,
            bodySize: body ? parseFloat(cs(body).fontSize) : null,
            bodyLineHeight: body ? parseFloat(cs(body).lineHeight) : null,
            bodyBorder: body ? cs(body).borderTopWidth : null,
            bodyBg: body ? cs(body).backgroundColor : null,
            bodyHeight: body ? Math.round(body.getBoundingClientRect().height) : null,
            backBorder: back ? cs(back).borderTopWidth : null,
            inspectorBorder: inspector ? cs(inspector).borderTopWidth : null,
          };
        })()
      : null;
    const doc = document.documentElement;
    return {
      theme: doc.getAttribute("data-theme"),
      overflowPx:
        Math.max(doc.scrollWidth, document.body.scrollWidth) - window.innerWidth,
      cards,
      meta,
      sentence,
      uppercase,
      arrows,
      feedLayout,
      smallFeedTargets,
      feedBehavior,
      pullquoteLayout,
      postStructure,
      smallMainTargets,
      studioLayout,
    };
  })()`;
}

async function runCase(cdp, base, cookie, route, viewport, theme) {
  const label = `${route.label} · ${viewport.label} · ${theme}`;
  console.log(`\n=== ${label} ===`);
  const page = await openPage(cdp, { ...viewport, theme });
  if (!route.noAuth) await setCookie(cdp, page.sessionId, base, cookie);
  await cdp.call("Page.navigate", { url: `${base}${route.path}` }, page.sessionId);
  await page.waitComplete();
  await sleep(500);

  if (route.open) {
    const clicked = await page.evalFn(`(() => {
      const el = document.querySelector(${JSON.stringify(route.open)});
      if (el) el.click();
      return Boolean(el);
    })()`);
    assertCond(clicked, `${route.label}: opened ${route.open}`, clicked);
    await sleep(300);
  }

  const m = await page.evalFn(measureScript(route));
  const prefix = `${route.label} ${viewport.label} ${theme}`;

  assertCond(m.theme === theme, `${prefix}: theme applied`, m.theme);
  assertCond(m.overflowPx <= 1, `${prefix}: zero horizontal overflow`, `${m.overflowPx}px`);

  if (route.feedLayout) {
    const f = m.feedLayout;
    assertCond(Boolean(f), `${prefix}: feed card found`, f);
    if (f) {
      assertCond(
        f.markerWidth === 64,
        `${prefix}: date marker is a fixed 4rem`,
        f.markerWidth,
      );
      assertCond(
        f.markerLeftOfTitle === true,
        `${prefix}: marker sits left of the body`,
        f,
      );
      assertCond(
        (f.dateVariant || "").includes("tabular-nums"),
        `${prefix}: date uses tabular figures`,
        f.dateVariant,
      );
      assertCond(
        f.dateFamily === f.publicationFamily,
        `${prefix}: date and publication share the mono face`,
        { date: f.dateFamily, publication: f.publicationFamily },
      );
      assertCond(
        f.titleFamily !== f.dateFamily,
        `${prefix}: title uses the display face`,
        { title: f.titleFamily, date: f.dateFamily },
      );
      assertCond(
        f.excerptFamily !== f.titleFamily,
        `${prefix}: excerpt uses the reading face`,
        { excerpt: f.excerptFamily, title: f.titleFamily },
      );
      assertCond(
        f.titleSize >= 26,
        `${prefix}: title is at least 26px`,
        f.titleSize,
      );
    }
    assertCond(
      m.smallFeedTargets.length === 0,
      `${prefix}: feed controls are at least 44px`,
      m.smallFeedTargets,
    );
    const b = m.feedBehavior;
    assertCond(Boolean(b), `${prefix}: feed behavior rendered`, b);
    if (b) {
      assertCond(
        b.comments.length > 0 &&
          b.comments.every((c) => /^\d+ comments?$/.test(c)),
        `${prefix}: comment counts keep their wording`,
        b.comments,
      );
      assertCond(
        b.locks.every(
          (l) => l.badge === "Followers only" && l.action.startsWith("Follow @"),
        ),
        `${prefix}: lock badge and action keep their wording`,
        b.locks,
      );
      assertCond(
        b.follows.every(
          (f) =>
            (f.pressed === "true" && f.data === "true" && f.label === "Following") ||
            (f.pressed === "false" && f.data === null && f.label === "Follow"),
        ),
        `${prefix}: follow state stays coherent`,
        b.follows,
      );
    }
  }

  if (route.pullquote) {
    const p = m.pullquoteLayout;
    assertCond(Boolean(p), `${prefix}: pull-quote rendered`, p);
    if (p) {
      assertCond(
        p.label === "Margin note",
        `${prefix}: pull-quote label is Margin note`,
        p.label,
      );
      assertCond(
        /IBM Plex Mono|monospace/.test(p.labelFamily || ""),
        `${prefix}: pull-quote label is mono`,
        p.labelFamily,
      );
      assertCond(
        p.labelSize === 10,
        `${prefix}: pull-quote label is 10px`,
        p.labelSize,
      );
      assertCond(
        /Newsreader|serif/.test(p.quoteFamily || ""),
        `${prefix}: pull-quote uses the reading face`,
        p.quoteFamily,
      );
      assertCond(
        p.quoteSize === 18,
        `${prefix}: pull-quote is 18px`,
        p.quoteSize,
      );
      assertCond(
        p.quoteStyle === "normal",
        `${prefix}: pull-quote is not italic`,
        p.quoteStyle,
      );
      assertCond(
        p.connectorHeight === "1px",
        `${prefix}: connector is a hairline`,
        p.connectorHeight,
      );
      assertCond(
        p.connectorOpacity === "0.55",
        `${prefix}: connector keeps the low opacity`,
        p.connectorOpacity,
      );
      assertCond(
        p.connectorTransform !== "none",
        `${prefix}: connector is diagonal`,
        p.connectorTransform,
      );
      assertCond(
        p.connectorColor !== "rgba(0, 0, 0, 0)",
        `${prefix}: connector uses the accent`,
        p.connectorColor,
      );
    }
    const s = m.postStructure;
    assertCond(Boolean(s), `${prefix}: post structure rendered`, s);
    if (s) {
      assertCond(
        s.header && s.breadcrumb && s.comments && s.commentHeading,
        `${prefix}: header, breadcrumb and comments stay intact`,
        s,
      );
    }
    assertCond(
      m.smallMainTargets.length === 0,
      `${prefix}: post controls are at least 44px`,
      m.smallMainTargets,
    );
  }

  assertCond(
    m.uppercase.length === 0,
    `${prefix}: no all-caps outside the lock-badge exception`,
    m.uppercase,
  );

  for (const s of m.sentence) {
    assertCond(Boolean(s.transform), `${prefix}: ${s.selector} renders`, s.text);
    if (s.transform) {
      assertCond(
        s.transform !== "uppercase",
        `${prefix}: ${s.selector} is sentence case`,
        { transform: s.transform, text: s.text },
      );
    }
  }

  if (route.meta.length > 0) {
    assertCond(m.meta.length > 0, `${prefix}: metadata rows found`, m.meta.length);
  }
  for (const row of m.meta) {
    assertCond(
      !META.test(row.text),
      `${prefix}: ${row.selector} has no joined dot or em dash`,
      row.text,
    );
  }

  assertCond(m.arrows.length === 0, `${prefix}: no arrow on a link or button`, m.arrows);

  for (const card of m.cards) {
    assertCond(
      card.radius === "16px",
      `${prefix}: ${card.selector} is 16px`,
      { radius: card.radius, text: card.text },
    );
  }
  if (route.requireCard) {
    assertCond(m.cards.length > 0, `${prefix}: at least one card found`, route.cards);
  }

  if (route.pullquote) {
    await page.evalFn(`(() => {
      const el = document.querySelector(".editorial-pullquote");
      if (el) el.scrollIntoView({ block: "center", behavior: "instant" });
      return Boolean(el);
    })()`);
    await sleep(200);
  }

  if (route.studio) {
    const requests = [];
    const off = cdp.on((msg) => {
      if (msg.sessionId !== page.sessionId) return;
      if (msg.method === "Network.requestWillBeSent") {
        requests.push({ method: msg.params.request.method, url: msg.params.request.url });
      }
    });

    const s = m.studioLayout;
    assertCond(Boolean(s), `${prefix}: studio writing surface rendered`, s);
    if (s) {
      assertCond(s.statusSize === 11, `${prefix}: status line is 11px`, s.statusSize);
      assertCond(
        /IBM Plex Mono|monospace/.test(s.statusFamily || ""),
        `${prefix}: status line is mono`,
        s.statusFamily,
      );
      assertCond(
        !/--status-live/.test(s.dotStyle || ""),
        `${prefix}: status dot is neutral, not live green`,
        s.dotStyle,
      );
      assertCond(s.dotWidth === 5, `${prefix}: status dot is 5px`, s.dotWidth);
      assertCond(s.dotOpacity === "0.7", `${prefix}: status dot is quiet`, s.dotOpacity);
      assertCond(
        /Instrument Serif|serif/.test(s.titleFamily || ""),
        `${prefix}: title uses the display face`,
        s.titleFamily,
      );
      assertCond(
        /Newsreader|serif/.test(s.bodyFamily || ""),
        `${prefix}: story uses the reading face`,
        s.bodyFamily,
      );
      assertCond(
        s.bodySize === 17,
        `${prefix}: story is 17px like the published post`,
        s.bodySize,
      );
      assertCond(
        s.bodyBorder === "0px",
        `${prefix}: story field has no border`,
        s.bodyBorder,
      );
      assertCond(
        s.bodyBg === "rgba(0, 0, 0, 0)",
        `${prefix}: story field sits on bare canvas`,
        s.bodyBg,
      );
      assertCond(
        s.backBorder === "0px",
        `${prefix}: back link is text-only chrome`,
        s.backBorder,
      );
      assertCond(
        s.inspectorBorder === "0px",
        `${prefix}: settings toggle is text-only chrome`,
        s.inspectorBorder,
      );
      assertCond(
        s.bodyHeight >= 480,
        `${prefix}: story field owns the viewport`,
        s.bodyHeight,
      );
    }
    assertCond(
      m.smallMainTargets.length === 0,
      `${prefix}: studio controls are at least 44px`,
      m.smallMainTargets,
    );

    const typed = await page.evalFn(`(() => {
      const setValue = (el, value) => {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
        descriptor.set.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      };
      const title = document.querySelector("#post-title");
      const body = document.querySelector("#post-body");
      if (!title || !body) return false;
      setValue(title, "CDP scratch draft");
      setValue(body, "CDP scratch body for the ${viewport.label.toLowerCase()} ${theme} notebook check.");
      return true;
    })()`);
    assertCond(typed, `${prefix}: typed into the title and story`, typed);

    let autosaved = false;
    let statusAfter = null;
    for (let i = 0; i < 48 && !autosaved; i++) {
      await sleep(250);
      statusAfter = await page.evalFn(
        `(() => { const el = document.querySelector(".studio-topbar-status"); return el ? el.textContent.replace(/\\s+/g, " ").trim() : null; })()`,
      );
      autosaved =
        /Saved/.test(statusAfter || "") &&
        requests.some((r) => r.method === "PUT" && r.url.includes("/draft"));
    }
    assertCond(
      autosaved,
      `${prefix}: autosave sent a draft PUT and reported Saved`,
      {
        status: statusAfter,
        puts: requests.filter((r) => r.method === "PUT").map((r) => r.url),
      },
    );

    const previewClicked = await page.evalFn(`(() => {
      const button = [...document.querySelectorAll(".studio-mode-btn")].find((el) => el.textContent.trim() === "Preview");
      if (button) button.click();
      return Boolean(button);
    })()`);
    await sleep(300);
    const previewState = await page.evalFn(`(() => {
      const pane = document.querySelector(".studio-preview-pane");
      const button = [...document.querySelectorAll(".studio-mode-btn")].find((el) => el.textContent.trim() === "Preview");
      return {
        pane: Boolean(pane),
        text: pane ? pane.textContent.replace(/\\s+/g, " ").trim().slice(0, 80) : null,
        pressed: button ? button.getAttribute("aria-pressed") : null,
        textarea: Boolean(document.querySelector(".studio-story-textarea")),
      };
    })()`);
    assertCond(previewClicked, `${prefix}: clicked Preview`, previewClicked);
    assertCond(
      previewState.pane &&
        previewState.pressed === "true" &&
        !previewState.textarea &&
        /CDP scratch body/.test(previewState.text || ""),
      `${prefix}: preview renders the story and swaps the textarea`,
      previewState,
    );

    const writeClicked = await page.evalFn(`(() => {
      const button = [...document.querySelectorAll(".studio-mode-btn")].find((el) => el.textContent.trim() === "Write");
      if (button) button.click();
      return Boolean(button);
    })()`);
    await sleep(300);
    const writeState = await page.evalFn(`(() => {
      const body = document.querySelector(".studio-story-textarea");
      return { body: Boolean(body), value: body ? body.value.slice(0, 60) : null };
    })()`);
    assertCond(
      writeClicked && writeState.body && /CDP scratch body/.test(writeState.value || ""),
      `${prefix}: Write restores the story text`,
      writeState,
    );

    const opened = await page.evalFn(`(() => {
      const trigger = document.querySelector(".studio-inspector-toggle");
      if (trigger) trigger.click();
      return Boolean(trigger);
    })()`);
    await sleep(350);
    const drawerOpen = await page.evalFn(`(() => {
      const drawer = document.querySelector("#studio-settings-drawer");
      const trigger = document.querySelector(".studio-inspector-toggle");
      const close = drawer ? drawer.querySelector(".studio-drawer-head button") : null;
      const drawerStyle = drawer ? getComputedStyle(drawer) : null;
      return {
        open: drawer ? drawer.getAttribute("data-open") : null,
        ariaHidden: drawer ? drawer.getAttribute("aria-hidden") : null,
        visibility: drawerStyle ? drawerStyle.visibility : null,
        expanded: trigger ? trigger.getAttribute("aria-expanded") : null,
        closeFocusable: close ? close.tabIndex >= 0 && !close.disabled : false,
      };
    })()`);
    assertCond(
      opened &&
        drawerOpen.open === "true" &&
        drawerOpen.ariaHidden === "false" &&
        drawerOpen.visibility === "visible" &&
        drawerOpen.expanded === "true" &&
        drawerOpen.closeFocusable,
      `${prefix}: settings drawer opens with a reachable Close control`,
      drawerOpen,
    );

    const drawerFocus = await page.evalFn(`new Promise((resolve) => {
      const close = document.querySelector(".studio-drawer-head button");
      const started = performance.now();
      const describe = () => {
        const active = document.activeElement;
        return {
          isClose: active === close,
          tag: active ? active.tagName : null,
          text: active ? (active.textContent || "").trim().slice(0, 24) : null,
        };
      };
      const check = () => {
        if (describe().isClose || performance.now() - started > 750) {
          resolve(describe());
          return;
        }
        requestAnimationFrame(check);
      };
      check();
    })`);
    assertCond(
      drawerFocus.isClose,
      `${prefix}: focus moves into the drawer once it is visible`,
      drawerFocus,
    );

    await cdp.call(
      "Input.dispatchKeyEvent",
      {
        type: "keyDown",
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
        nativeVirtualKeyCode: 27,
      },
      page.sessionId,
    );
    await cdp.call(
      "Input.dispatchKeyEvent",
      {
        type: "keyUp",
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
        nativeVirtualKeyCode: 27,
      },
      page.sessionId,
    );
    await sleep(350);
    const drawerClosed = await page.evalFn(`(() => {
      const drawer = document.querySelector("#studio-settings-drawer");
      const trigger = document.querySelector(".studio-inspector-toggle");
      return {
        open: drawer ? drawer.getAttribute("data-open") : null,
        expanded: trigger ? trigger.getAttribute("aria-expanded") : null,
        focus: document.activeElement ? (document.activeElement.textContent || "").trim().slice(0, 24) : null,
      };
    })()`);
    assertCond(
      drawerClosed.open === "false" &&
        drawerClosed.expanded === "false" &&
        drawerClosed.focus === "Post settings",
      `${prefix}: Escape closes the drawer and returns focus`,
      drawerClosed,
    );

    off();
  }

  const shot = await cdp.call("Page.captureScreenshot", { format: "png" }, page.sessionId);
  const file = `design-tells-${route.label}-${viewport.label.toLowerCase()}-${theme}.png`;
  fs.writeFileSync(path.join(LOG_DIR, file), Buffer.from(shot.data, "base64"));
  console.log(`  saved .logs/${file}`);
  await page.close();
}

async function ensureScratchDraft(base, cookie) {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  try {
    const existing = await pool.query(
      `select p.id
         from posts p
         join draft_state d on d.post_id = p.id
        where d.title = $1 and p.status = 'draft'
        limit 1`,
      ["CDP scratch draft"],
    );
    if ((existing.rowCount ?? 0) > 0) return existing.rows[0].id;

    const publication = await pool.query(
      `select id from publications where slug = $1 limit 1`,
      ["full-time-notes"],
    );
    if ((publication.rowCount ?? 0) === 0) {
      throw new Error("seeded studio publication not found");
    }

    const res = await fetch(`${base}/api/posts`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        origin: base,
        referer: `${base}/dashboard`,
        cookie: `${cookie.name}=${cookie.value}`,
      },
      body: JSON.stringify({ publicationId: publication.rows[0].id }),
    });
    if (res.status !== 201) {
      throw new Error(
        `scratch draft create failed: ${res.status} ${(await res.text()).slice(0, 160)}`,
      );
    }
    return (await res.json()).id;
  } finally {
    await pool.end();
  }
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required (migrated + seeded; see file header)");
  }
  const port = await freePort();
  const cdpPort = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const profileDir = path.join(LOG_DIR, `chrome-design-tells-${cdpPort}`);
  const server = await startServer(port);
  let chrome = null;
  try {
    const cookie = await signIn(base);
    console.log(`sign-in ok: cookie=${cookie.name} set=true`);
    const studioId = await ensureScratchDraft(base, cookie);
    const started = await startChrome(cdpPort, profileDir, port);
    chrome = started.proc;
    const cdp = makeCdp(started.wsUrl);
    try {
      const routes = [
        {
          label: "landing",
          path: "/",
          cards: [".spotlight-card"],
          meta: [],
          sentence: [],
          noAuth: true,
          requireCard: true,
        },
        {
          label: "topics-index",
          path: "/topics",
          cards: [".topic-card"],
          meta: [],
          sentence: [],
          requireCard: true,
        },
        {
          label: "feed",
          path: "/feed",
          cards: [".feed-card", ".feed-empty"],
          meta: [".feed-card-meta"],
          sentence: [".feed-eyebrow", ".feed-lock-badge", ".feed-tune-legend"],
          open: "button[aria-controls='feed-tune-panel']",
          requireCard: true,
          feedLayout: true,
        },
        {
          label: "post",
          path: POST_PATH,
          cards: [".post-gate-card"],
          meta: ["article header"],
          sentence: [],
          pullquote: true,
        },
        {
          label: "dashboard",
          path: "/dashboard",
          // The only dashboard card is the state-only onboarding panel, which
          // is covered by tests/design-tells-radius.test.ts. The seeded
          // dashboard renders post rows, not rounded cards.
          cards: [],
          meta: [".workspace-pub-meta", ".ghost-post-meta"],
          sentence: [],
        },
        {
          label: "studio",
          path: `/studio/${studioId}`,
          cards: [".studio-prose-card"],
          meta: [".studio-topbar-status", ".studio-sheet-footer"],
          sentence: [],
          studio: true,
        },
        {
          label: "settings",
          path: "/settings/privacy",
          cards: ["main section"],
          meta: ["main p.font-mono"],
          sentence: [],
          requireCard: true,
        },
        {
          label: "search",
          path: SEARCH_PATH,
          cards: [],
          meta: ["main ul li p.text-xs"],
          sentence: [],
        },
        {
          label: "topics",
          path: TOPIC_PATH,
          cards: [".topic-card"],
          meta: ["main ul li p.text-xs"],
          sentence: [],
        },
      ];
      const routeFilter = (process.env.CDP_ROUTES || "")
        .split(",")
        .map((label) => label.trim())
        .filter(Boolean);
      const selectedRoutes =
        routeFilter.length === 0
          ? routes
          : routes.filter((route) => routeFilter.includes(route.label));
      if (selectedRoutes.length === 0) {
        throw new Error(`CDP_ROUTES matched no route: ${routeFilter.join(",")}`);
      }
      const viewports = [
        { label: "Desktop", width: 1440, height: 900, dpr: 1, mobile: false },
        { label: "Mobile", width: 390, height: 844, dpr: 2, mobile: true },
      ];
      for (const theme of ["dark", "light"]) {
        for (const viewport of viewports) {
          for (const route of selectedRoutes) {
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
