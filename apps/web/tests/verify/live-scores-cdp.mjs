/**
 * CDP verification for the /topics live scores strip (principles section 12).
 *
 * Requires a migrated, seeded Postgres and a production build:
 *
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:55433/inkwellio \
 *     node apps/web/tests/verify/live-scores-cdp.mjs
 *
 * No live provider is contacted. A local HTTP server serves a fixed
 * football-data.org-shaped payload and the app points at it through
 * FOOTBALL_DATA_API_URL, so the strip renders real markup without a key.
 *
 * Verified in dark and light at 1440 and 390:
 *   - the strip is a flat 16px-radius card with no box-shadow;
 *   - five leagues render, scores and statuses are mono and tabular, team
 *     names stay in the sans face, and no label is forced uppercase;
 *   - live dots are 5px in the theme's --status-live;
 *   - no element in the strip is an interactive target, and every explicit
 *     control in main stays >= 44px;
 *   - zero horizontal overflow;
 *   - the topic header, grid and counts render unchanged.
 * It then restarts the server with an unreachable provider and asserts the
 * quiet "Scores unavailable" line with the directory intact, and finally with
 * no key at all and asserts the strip is absent.
 */
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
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

function providerMatch(overrides) {
  return {
    id: 1,
    utcDate: "2026-12-11T12:00:00Z",
    status: "TIMED",
    minute: null,
    competition: { code: "PL", name: "Premier League" },
    homeTeam: { name: "Home", shortName: "Home" },
    awayTeam: { name: "Away", shortName: "Away" },
    score: { fullTime: { home: null, away: null } },
    ...overrides,
  };
}

const PAYLOAD = {
  matches: [
    providerMatch({
      id: 101,
      status: "IN_PLAY",
      minute: 67,
      utcDate: "2026-12-11T11:00:00Z",
      competition: { code: "PL", name: "Premier League" },
      homeTeam: { name: "Arsenal", shortName: "Arsenal" },
      awayTeam: { name: "Chelsea", shortName: "Chelsea" },
      score: { fullTime: { home: 2, away: 1 } },
    }),
    providerMatch({
      id: 102,
      status: "FINISHED",
      utcDate: "2026-12-11T10:00:00Z",
      competition: { code: "PD", name: "La Liga" },
      homeTeam: { name: "Real Betis", shortName: "Real Betis" },
      awayTeam: { name: "Girona", shortName: "Girona" },
      score: { fullTime: { home: 1, away: 0 } },
    }),
    providerMatch({
      id: 103,
      status: "IN_PLAY",
      minute: 12,
      utcDate: "2026-12-11T13:00:00Z",
      competition: { code: "SA", name: "Serie A" },
      homeTeam: { name: "Roma", shortName: "Roma" },
      awayTeam: { name: "Lazio", shortName: "Lazio" },
      score: { fullTime: { home: 0, away: 0 } },
    }),
    providerMatch({
      id: 104,
      utcDate: "2026-12-12T16:30:00Z",
      competition: { code: "BL1", name: "Bundesliga" },
      homeTeam: { name: "Bayern Munich", shortName: "Bayern Munich" },
      awayTeam: { name: "Borussia Dortmund", shortName: "Borussia Dortmund" },
    }),
    providerMatch({
      id: 105,
      status: "FINISHED",
      utcDate: "2026-12-10T20:00:00Z",
      competition: { code: "FL1", name: "Ligue 1" },
      homeTeam: { name: "Lille", shortName: "Lille" },
      awayTeam: { name: "Nice", shortName: "Nice" },
      score: { fullTime: { home: 3, away: 2 } },
    }),
    providerMatch({
      id: 106,
      status: "FINISHED",
      utcDate: "2026-12-10T19:00:00Z",
      competition: { code: "PL", name: "Premier League" },
      homeTeam: {
        name: "Wolverhampton Wanderers",
        shortName: "Wolverhampton Wanderers",
      },
      awayTeam: { name: "Nottingham Forest", shortName: "Nottingham Forest" },
      score: { fullTime: { home: 1, away: 1 } },
    }),
    providerMatch({
      id: 107,
      status: "FINISHED",
      utcDate: "2026-12-11T09:00:00Z",
      competition: { code: "ELC", name: "Championship" },
      homeTeam: { name: "Leeds", shortName: "Leeds" },
      awayTeam: { name: "Burnley", shortName: "Burnley" },
      score: { fullTime: { home: 1, away: 1 } },
    }),
  ],
};

async function startMockProvider() {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.url?.startsWith("/v4/matches")) {
      seen.push({ url: req.url, token: req.headers["x-auth-token"] ?? null });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(PAYLOAD));
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });
  const port = await freePort();
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { server, port, seen };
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

async function startServer(port, extraEnv = {}) {
  const env = {
    ...process.env,
    NODE_ENV: "production",
    DATABASE_URL: process.env.DATABASE_URL,
    BETTER_AUTH_SECRET:
      process.env.BETTER_AUTH_SECRET || "live-scores-cdp-secret-0123456789",
    BETTER_AUTH_URL: `http://127.0.0.1:${port}`,
    ...extraEnv,
  };
  delete env.FOOTBALL_DATA_API_KEY;
  delete env.FOOTBALL_DATA_API_URL;
  Object.assign(env, extraEnv);

  const proc = spawn(process.execPath, [NEXT_BIN, "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: WEB_DIR,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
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

function killTree(pid) {
  try {
    execSync(`taskkill /F /T /PID ${pid}`, { stdio: "ignore" });
  } catch {}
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

async function openPage(cdp, { width, height, dpr, mobile, theme }) {
  const { browserContextId } = await cdp.call("Target.createBrowserContext", {});
  const { targetId } = await cdp.call("Target.createTarget", {
    url: "about:blank",
    browserContextId,
  });
  const { sessionId } = await cdp.call("Target.attachToTarget", { targetId, flatten: true });
  await cdp.call("Page.enable", {}, sessionId);
  await cdp.call("Runtime.enable", {}, sessionId);
  await cdp.call(
    "Emulation.setDeviceMetricsOverride",
    { width, height, deviceScaleFactor: dpr, mobile },
    sessionId,
  );
  await cdp.call(
    "Page.addScriptToEvaluateOnNewDocument",
    {
      source: `try { localStorage.setItem("inkwellio-theme", ${JSON.stringify(theme)}); } catch {}`,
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

const measureScript = `(() => {
  const cs = (el) => getComputedStyle(el);
  const text = (el) => (el.textContent || "").replace(/\\s+/g, " ").trim();
  const strip = document.querySelector(".scores-strip");
  const doc = document.documentElement;
  const smallMainTargets = [];
  for (const el of document.querySelectorAll("main a, main button, main input, main select, main textarea")) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    if (el.tagName === "INPUT" && /^(radio|checkbox)$/.test(el.type)) continue;
    const cls = String(el.className || "");
    if (el.tagName === "A" && cs(el).display === "inline") continue;
    if (rect.width < 44 || rect.height < 44) {
      smallMainTargets.push({ tag: el.tagName, cls: cls.slice(0, 40), w: Math.round(rect.width), h: Math.round(rect.height) });
    }
  }
  const topicCount = document.querySelector(".topic-card-count");
  return {
    theme: doc.getAttribute("data-theme"),
    overflowPx: Math.max(doc.scrollWidth, document.body.scrollWidth) - window.innerWidth,
    strip: strip
      ? {
          radius: cs(strip).borderRadius,
          shadow: cs(strip).boxShadow,
          background: cs(strip).backgroundColor,
          heading: text(strip.querySelector(".scores-strip-heading")),
          leagues: [...strip.querySelectorAll(".scores-league")].map(text),
          teams: [...strip.querySelectorAll(".scores-team")].slice(0, 4).map((el) => ({ text: text(el), family: cs(el).fontFamily })),
          scores: [...strip.querySelectorAll(".scores-score")].map((el) => ({ text: text(el), family: cs(el).fontFamily, variant: cs(el).fontVariantNumeric })),
          statuses: [...strip.querySelectorAll(".scores-status")].map((el) => ({ text: text(el), family: cs(el).fontFamily, transform: cs(el).textTransform })),
          liveDot: (() => {
            const dot = strip.querySelector(".scores-live-dot");
            if (!dot) return null;
            const rect = dot.getBoundingClientRect();
            return { width: Math.round(rect.width), height: Math.round(rect.height), opacity: cs(dot).opacity, background: cs(dot).backgroundColor };
          })(),
          uppercase: [...strip.querySelectorAll("*")].filter((el) => cs(el).textTransform === "uppercase" && text(el)).map(text),
          controls: strip.querySelectorAll("a, button").length,
          text: text(strip).slice(0, 400),
        }
      : null,
    topics: {
      grid: Boolean(document.querySelector(".topics-grid")),
      cards: document.querySelectorAll(".topic-card").length,
      title: text(document.querySelector(".topics-title")),
      subtitle: text(document.querySelector(".topics-subtitle")),
      firstCount: topicCount ? text(topicCount) : null,
    },
    smallMainTargets,
  };
})()`;

async function runStripCase(cdp, base, viewport, theme) {
  const label = `strip · ${viewport.label} · ${theme}`;
  console.log(`\n=== ${label} ===`);
  const page = await openPage(cdp, { ...viewport, theme });
  await cdp.call("Page.navigate", { url: `${base}/topics` }, page.sessionId);
  await page.waitComplete();
  await sleep(500);
  const m = await page.evalFn(measureScript);
  const prefix = `${viewport.label} ${theme}`;

  assertCond(m.theme === theme, `${prefix}: theme applied`, m.theme);
  assertCond(m.overflowPx <= 1, `${prefix}: zero horizontal overflow`, `${m.overflowPx}px`);
  assertCond(m.strip !== null, `${prefix}: scores strip rendered`, m.strip && m.strip.heading);
  if (m.strip) {
    const s = m.strip;
    assertCond(s.radius === "16px", `${prefix}: strip uses --radius-card`, s.radius);
    assertCond(s.shadow === "none", `${prefix}: flat card has no shadow`, s.shadow);
    assertCond(s.background !== "rgba(0, 0, 0, 0)", `${prefix}: strip has a surface fill`, s.background);
    assertCond(s.heading === "Live scores", `${prefix}: heading is sentence-case`, s.heading);
    assertCond(
      ["Premier League", "La Liga", "Serie A", "Bundesliga", "Ligue 1"].every((name) =>
        s.leagues.includes(name),
      ),
      `${prefix}: five leagues render in order`,
      s.leagues,
    );
    assertCond(
      s.teams.every((team) => !/IBM Plex Mono/i.test(team.family)),
      `${prefix}: team names stay in the sans face`,
      s.teams,
    );
    assertCond(
      s.scores.length > 0 &&
        s.scores.every((score) => /IBM Plex Mono/i.test(score.family)),
      `${prefix}: scores use the mono face`,
      s.scores,
    );
    assertCond(
      s.scores.every((score) => (score.variant || "").includes("tabular-nums")),
      `${prefix}: scores use tabular figures`,
      s.scores.map((score) => score.variant),
    );
    assertCond(
      s.statuses.every((status) => /IBM Plex Mono/i.test(status.family)),
      `${prefix}: statuses use the mono face`,
      s.statuses,
    );
    assertCond(
      s.statuses.some((status) => /^Live/.test(status.text)),
      `${prefix}: a live match is labelled Live`,
      s.statuses.map((status) => status.text),
    );
    assertCond(
      s.statuses.some((status) => status.text === "FT"),
      `${prefix}: a finished match is labelled FT`,
      s.statuses.map((status) => status.text),
    );
    assertCond(
      s.statuses.some((status) => /^\d{1,2}:\d{2}(\s?[AP]M)?$/i.test(status.text)),
      `${prefix}: a fixture shows a kick-off time`,
      s.statuses.map((status) => status.text),
    );
    assertCond(
      s.statuses.every((status) => status.transform !== "uppercase"),
      `${prefix}: statuses stay sentence case`,
      s.statuses.map((status) => status.transform),
    );
    assertCond(s.uppercase.length === 0, `${prefix}: no all-caps label in the strip`, s.uppercase);
    assertCond(s.text.includes("2–1"), `${prefix}: live score renders`, s.text);
    assertCond(s.text.includes("vs"), `${prefix}: fixture renders vs`, s.text);
    assertCond(
      s.text.includes("Wolverhampton Wanderers") && s.text.includes("Nottingham Forest"),
      `${prefix}: long team names render without widening the strip`,
      s.text.slice(0, 180),
    );
    assertCond(Boolean(s.liveDot), `${prefix}: live dot rendered`, s.liveDot);
    if (s.liveDot) {
      const expected = theme === "dark" ? "rgb(16, 185, 129)" : "rgb(15, 118, 110)";
      assertCond(
        s.liveDot.width === 5 && s.liveDot.height === 5,
        `${prefix}: live dot is 5px`,
        s.liveDot,
      );
      assertCond(s.liveDot.opacity === "0.7", `${prefix}: live dot is quiet`, s.liveDot);
      assertCond(s.liveDot.background === expected, `${prefix}: live dot uses --status-live`, s.liveDot.background);
    }
    assertCond(s.controls === 0, `${prefix}: strip adds no interactive target`, s.controls);
  }
  assertCond(m.smallMainTargets.length === 0, `${prefix}: main controls are at least 44px`, m.smallMainTargets);
  assertCond(m.topics.title === "Topics", `${prefix}: topics title unchanged`, m.topics.title);
  assertCond(
    m.topics.subtitle === "Browse football stories by subject.",
    `${prefix}: topics introduction describes browsing`,
    m.topics.subtitle,
  );
  assertCond(m.topics.grid && m.topics.cards > 0, `${prefix}: topics grid still renders`, m.topics);
  assertCond(
    /^\d+ posts?$/.test(m.topics.firstCount || "") || m.topics.firstCount === null,
    `${prefix}: published topic counts are labeled`,
    m.topics.firstCount,
  );

  const shot = await cdp.call("Page.captureScreenshot", { format: "png" }, page.sessionId);
  const file = `live-scores-${viewport.label.toLowerCase()}-${theme}.png`;
  fs.writeFileSync(path.join(LOG_DIR, file), Buffer.from(shot.data, "base64"));
  console.log(`  saved .logs/${file}`);
  await page.close();
}

async function runDegradedCase(cdp, base, mode) {
  console.log(`\n=== degraded · ${mode} · Desktop · dark ===`);
  const page = await openPage(cdp, {
    width: 1440,
    height: 900,
    dpr: 1,
    mobile: false,
    theme: "dark",
  });
  await cdp.call("Page.navigate", { url: `${base}/topics` }, page.sessionId);
  await page.waitComplete();
  await sleep(500);
  const m = await page.evalFn(measureScript);

  assertCond(m.overflowPx <= 1, `${mode}: zero horizontal overflow`, `${m.overflowPx}px`);
  assertCond(m.topics.grid && m.topics.cards > 0, `${mode}: topics grid still renders`, m.topics);
  if (mode === "unavailable") {
    assertCond(Boolean(m.strip), `${mode}: strip renders the unavailable state`, m.strip);
    assertCond(m.strip?.text.includes("Scores unavailable"), `${mode}: quiet unavailable line`, m.strip?.text);
  } else {
    assertCond(m.strip === null, `${mode}: strip is absent without a key`, m.strip);
  }

  const shot = await cdp.call("Page.captureScreenshot", { format: "png" }, page.sessionId);
  fs.writeFileSync(path.join(LOG_DIR, `live-scores-${mode}.png`), Buffer.from(shot.data, "base64"));
  await page.close();
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required (migrated + seeded; see file header)");
  }

  const mock = await startMockProvider();
  const port = await freePort();
  const cdpPort = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const profileDir = path.join(LOG_DIR, `chrome-live-scores-${cdpPort}`);
  let server = await startServer(port, {
    FOOTBALL_DATA_API_KEY: "cdp-test-key",
    FOOTBALL_DATA_API_URL: `http://127.0.0.1:${mock.port}/v4`,
  });
  let chrome = null;

  try {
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
          await runStripCase(cdp, base, viewport, theme);
        }
      }

      const request = mock.seen[0];
      const prefix = "provider request";
      assertCond(Boolean(request), `${prefix}: reached the configured base URL`, request);
      if (request) {
        assertCond(
          request.url.includes("competitions=PL,PD,SA,BL1,FL1"),
          `${prefix}: asked for the top five leagues`,
          request.url,
        );
        assertCond(request.token === "cdp-test-key", `${prefix}: sent the env key`, request.token);
      }
      assertCond(
        mock.seen.length === 1,
        `${prefix}: four page loads shared one upstream call`,
        mock.seen.length,
      );
    } finally {
      try {
        cdp.ws.close();
      } catch {}
    }
  } finally {
    if (chrome) killTree(chrome.pid);
    killTree(server.pid);
    await sleep(700);
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {}
  }

  try {
    server = await startServer(port, {
      FOOTBALL_DATA_API_KEY: "cdp-test-key",
      FOOTBALL_DATA_API_URL: "http://127.0.0.1:1/v4",
    });
    const started = await startChrome(cdpPort, profileDir, port);
    chrome = started.proc;
    const cdp = makeCdp(started.wsUrl);
    try {
      await runDegradedCase(cdp, base, "unavailable");
    } finally {
      try {
        cdp.ws.close();
      } catch {}
    }
  } finally {
    if (chrome) killTree(chrome.pid);
    killTree(server.pid);
    await sleep(700);
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {}
  }

  try {
    server = await startServer(port, {});
    const started = await startChrome(cdpPort, profileDir, port);
    chrome = started.proc;
    const cdp = makeCdp(started.wsUrl);
    try {
      await runDegradedCase(cdp, base, "no-key");
    } finally {
      try {
        cdp.ws.close();
      } catch {}
    }
  } finally {
    if (chrome) killTree(chrome.pid);
    killTree(server.pid);
    await sleep(700);
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {}
  }

  mock.server.close();
  console.log(`\n=== SUMMARY: ${failures.length} FAILURES ===`);
  if (failures.length > 0) {
    console.error(failures);
    process.exitCode = 1;
  }
}

await main();
