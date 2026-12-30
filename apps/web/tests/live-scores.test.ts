import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScoresStrip } from "../src/components/scores/scores-strip";
import {
  COMPETITION_ORDER,
  getScoresSnapshot,
  type ScoreMatch,
  type ScoresSnapshot,
} from "../src/modules/scores";

const BASE = "https://example.test/v4";

function providerMatch(overrides: Record<string, unknown>) {
  return {
    id: 1,
    utcDate: "2026-03-07T12:00:00Z",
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
      utcDate: "2026-03-07T11:00:00Z",
      competition: { code: "PL", name: "Premier League" },
      homeTeam: { name: "Arsenal", shortName: "Arsenal" },
      awayTeam: { name: "Chelsea", shortName: "Chelsea" },
      score: { fullTime: { home: 2, away: 1 } },
    }),
    providerMatch({
      id: 102,
      status: "FINISHED",
      utcDate: "2026-03-07T10:00:00Z",
      competition: { code: "PD", name: "La Liga" },
      homeTeam: { name: "Real Betis", shortName: "Betis" },
      awayTeam: { name: "Girona", shortName: "Girona" },
      score: { fullTime: { home: 1, away: 0 } },
    }),
    providerMatch({
      id: 103,
      status: "IN_PLAY",
      minute: 12,
      utcDate: "2026-03-07T13:00:00Z",
      competition: { code: "SA", name: "Serie A" },
      homeTeam: { name: "Roma", shortName: "Roma" },
      awayTeam: { name: "Lazio", shortName: "Lazio" },
      score: { fullTime: { home: 0, away: 0 } },
    }),
    providerMatch({
      id: 104,
      utcDate: "2026-03-08T16:30:00Z",
      competition: { code: "BL1", name: "Bundesliga" },
      homeTeam: { name: "Bayern", shortName: "Bayern" },
      awayTeam: { name: "Dortmund", shortName: "Dortmund" },
    }),
    providerMatch({
      id: 105,
      status: "FINISHED",
      utcDate: "2026-03-06T20:00:00Z",
      competition: { code: "FL1", name: "Ligue 1" },
      homeTeam: { name: "Lille", shortName: "Lille" },
      awayTeam: { name: "Nice", shortName: "Nice" },
      score: { fullTime: { home: 3, away: 2 } },
    }),
    providerMatch({
      id: 106,
      status: "FINISHED",
      utcDate: "2026-03-06T19:00:00Z",
      competition: { code: "PL", name: "Premier League" },
      homeTeam: { name: "Everton", shortName: "Everton" },
      awayTeam: { name: "Fulham", shortName: "Fulham" },
      score: { fullTime: { home: 0, away: 2 } },
    }),
    providerMatch({
      id: 107,
      status: "FINISHED",
      utcDate: "2026-03-07T09:00:00Z",
      competition: { code: "ELC", name: "Championship" },
      homeTeam: { name: "Leeds", shortName: "Leeds" },
      awayTeam: { name: "Burnley", shortName: "Burnley" },
      score: { fullTime: { home: 1, away: 1 } },
    }),
    providerMatch({
      id: 108,
      status: "POSTPONED",
      competition: { code: "PL", name: "Premier League" },
    }),
  ],
};

function okFetch(body: unknown = PAYLOAD) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
}

const NOW = new Date("2026-03-07T12:00:00Z");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("football-data scores snapshot", () => {
  it("hides the strip without an API key and never calls the network", async () => {
    vi.stubEnv("FOOTBALL_DATA_API_KEY", "");
    const fetchImpl = okFetch();
    const snapshot = await getScoresSnapshot({ fetchImpl, now: NOW, useCache: false });
    expect(snapshot).toEqual({ kind: "hidden" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("requests the five leagues over a yesterday-to-tomorrow window with the key header", async () => {
    const fetchImpl = okFetch();
    await getScoresSnapshot({
      apiKey: "secret-key",
      apiUrl: BASE,
      fetchImpl,
      now: NOW,
      useCache: false,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      `${BASE}/matches?competitions=${COMPETITION_ORDER.join(",")}&dateFrom=2026-03-06&dateTo=2026-03-08`,
    );
    expect(init.headers).toMatchObject({ "X-Auth-Token": "secret-key" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("keeps only the top five leagues, drops postponed games, and orders live, finished, scheduled", async () => {
    const snapshot = await getScoresSnapshot({
      apiKey: "k",
      apiUrl: BASE,
      fetchImpl: okFetch(),
      now: NOW,
      useCache: false,
    });

    expect(snapshot.kind).toBe("ok");
    if (snapshot.kind !== "ok") return;

    expect(snapshot.matches).toHaveLength(6);
    expect(snapshot.matches.map((m) => m.competitionCode)).not.toContain("ELC");
    expect(snapshot.matches.map((m) => m.status)).toEqual([
      "live",
      "live",
      "finished",
      "finished",
      "finished",
      "scheduled",
    ]);
    expect(snapshot.matches.map((m) => m.id)).toEqual([
      "101",
      "103",
      "106",
      "102",
      "105",
      "104",
    ]);

    const live = snapshot.matches[0]!;
    expect(live).toMatchObject({
      homeTeam: "Arsenal",
      awayTeam: "Chelsea",
      homeScore: 2,
      awayScore: 1,
      minute: 67,
      status: "live",
      competitionName: "Premier League",
    });

    expect(snapshot.matches[5]).toMatchObject({
      homeTeam: "Bayern",
      awayTeam: "Dortmund",
      homeScore: null,
      awayScore: null,
      status: "scheduled",
    });
  });

  it("caps the strip at ten rows while keeping live matches first", async () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      providerMatch({
        id: 200 + index,
        status: index % 2 === 0 ? "IN_PLAY" : "FINISHED",
        minute: 5,
        utcDate: `2026-03-07T${String(10 + (index % 10)).padStart(2, "0")}:00:00Z`,
        competition: {
          code: COMPETITION_ORDER[index % COMPETITION_ORDER.length],
          name: "League",
        },
        score: { fullTime: { home: index % 4, away: 1 } },
      }),
    );
    const snapshot = await getScoresSnapshot({
      apiKey: "k",
      apiUrl: BASE,
      fetchImpl: okFetch({ matches: many }),
      now: NOW,
      useCache: false,
    });

    expect(snapshot.kind).toBe("ok");
    if (snapshot.kind !== "ok") return;
    expect(snapshot.matches).toHaveLength(10);
    expect(snapshot.matches.filter((m) => m.status === "live")).toHaveLength(10);
  });

  it("returns unavailable without throwing for a non-200 response", async () => {
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 503 }));
    const snapshot = await getScoresSnapshot({
      apiKey: "k",
      apiUrl: BASE,
      fetchImpl,
      now: NOW,
      useCache: false,
    });
    expect(snapshot).toEqual({ kind: "unavailable" });
  });

  it("returns unavailable without throwing when the provider is unreachable", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const snapshot = await getScoresSnapshot({
      apiKey: "k",
      apiUrl: BASE,
      fetchImpl,
      now: NOW,
      useCache: false,
    });
    expect(snapshot).toEqual({ kind: "unavailable" });
  });

  it("returns unavailable on malformed payloads instead of rendering invented scores", async () => {
    for (const body of [{}, { matches: "nope" }, null]) {
      const snapshot = await getScoresSnapshot({
        apiKey: "k",
        apiUrl: BASE,
        fetchImpl: okFetch(body),
        now: NOW,
        useCache: false,
      });
      expect(snapshot).toEqual({ kind: "unavailable" });
    }
  });

  it("times out a hanging provider cleanly", async () => {
    const fetchImpl = vi.fn(() => new Promise<Response>(() => {}));
    const started = performance.now();
    const snapshot = await getScoresSnapshot({
      apiKey: "k",
      apiUrl: BASE,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: NOW,
      timeoutMs: 25,
      useCache: false,
    });
    expect(snapshot).toEqual({ kind: "unavailable" });
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it("hides an empty window rather than showing an empty card", async () => {
    const snapshot = await getScoresSnapshot({
      apiKey: "k",
      apiUrl: BASE,
      fetchImpl: okFetch({ matches: [] }),
      now: NOW,
      useCache: false,
    });
    expect(snapshot).toEqual({ kind: "hidden" });
  });

  it("never caches an unavailable result", async () => {
    const failing = vi.fn(async () => new Response("nope", { status: 502 }));
    const first = await getScoresSnapshot({
      apiKey: "k",
      apiUrl: BASE,
      fetchImpl: failing,
      now: NOW,
      useCache: true,
    });
    expect(first.kind).toBe("unavailable");

    const succeeding = okFetch();
    const second = await getScoresSnapshot({
      apiKey: "k",
      apiUrl: BASE,
      fetchImpl: succeeding,
      now: new Date(NOW.getTime() + 1_000),
      useCache: true,
    });
    expect(second.kind).toBe("ok");
    expect(succeeding).toHaveBeenCalledTimes(1);
  });
});

const MATCH: ScoreMatch = {
  id: "101",
  competitionCode: "PL",
  competitionName: "Premier League",
  homeTeam: "Arsenal",
  awayTeam: "Chelsea",
  homeScore: 2,
  awayScore: 1,
  status: "live",
  minute: 67,
  kickoff: "2026-03-07T11:00:00Z",
};

function render(snapshot: ScoresSnapshot): string {
  return renderToStaticMarkup(createElement(ScoresStrip, { snapshot }));
}

describe("ScoresStrip rendering", () => {
  it("renders nothing when the feature is off", () => {
    expect(render({ kind: "hidden" })).toBe("");
  });

  it("renders a quiet unavailable line without touching the directory", () => {
    const html = render({ kind: "unavailable" });
    expect(html).toContain("Scores unavailable");
    expect(html).toContain('class="scores-strip"');
    expect(html).toContain('role="status"');
  });

  it("renders league, teams, mono scores, and live status", () => {
    const html = render({ kind: "ok", matches: [MATCH] });
    expect(html).toContain('aria-labelledby="scores-heading"');
    expect(html).toContain('id="scores-heading"');
    expect(html).toContain("Premier League");
    expect(html).toContain("Arsenal");
    expect(html).toContain("Chelsea");
    expect(html).toContain("2–1");
    expect(html).toContain("scores-score");
    expect(html).toContain("scores-live-dot");
    expect(html).toContain("Live 67");
    expect(html).toContain('aria-label="Live, 67 minutes"');
    expect(html).not.toMatch(/text-transform/i);
  });

  it("shows vs for a fixture and never invents a 0-0", () => {
    const html = render({
      kind: "ok",
      matches: [
        {
          ...MATCH,
          id: "104",
          competitionCode: "BL1",
          competitionName: "Bundesliga",
          homeTeam: "Bayern",
          awayTeam: "Dortmund",
          homeScore: null,
          awayScore: null,
          status: "scheduled",
          minute: null,
          kickoff: "2026-03-08T16:30:00Z",
        },
      ],
    });
    expect(html).toContain("vs");
    expect(html).not.toContain("0–0");
    expect(html).toContain("scores-status");
  });
});

const css = readFileSync(
  fileURLToPath(new URL("../src/app/globals.css", import.meta.url)),
  "utf8",
);
const page = readFileSync(
  fileURLToPath(new URL("../src/app/topics/page.tsx", import.meta.url)),
  "utf8",
);

function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) return "";
  const end = css.indexOf("}", start);
  return css.slice(start, end === -1 ? undefined : end);
}

describe("live scores design rules", () => {
  it("uses the existing flat card tokens and no shadow", () => {
    const strip = block(".scores-strip");
    expect(strip).not.toBe("");
    expect(strip).toContain("border: 1px solid var(--border-hairline)");
    expect(strip).toContain("border-radius: var(--radius-card)");
    expect(strip).toContain("background: var(--bg-surface1)");
    expect(strip).not.toContain("box-shadow");
  });

  it("keeps scores and status in the mono face with tabular figures", () => {
    const score = block(".scores-score");
    expect(score).toContain("font-family: var(--font-mono)");
    expect(score).toContain("font-variant-numeric: tabular-nums");

    const status = block(".scores-status");
    expect(status).toContain("font-family: var(--font-mono)");
    expect(status).not.toContain("text-transform: uppercase");

    const league = block(".scores-league");
    expect(league).toContain("font-family: var(--font-mono)");
    expect(league).not.toContain("text-transform: uppercase");
  });

  it("mounts the strip on /topics only", () => {
    expect(page).toContain('from "@/modules/scores"');
    expect(page).toContain('from "@/components/scores/scores-strip"');
    expect(page).toContain("<DirectoryScores snapshot={scoresPromise} />");
    expect(page).toContain("const scoresPromise = getScoresSnapshot();");
    expect(page).toContain("<ScoresStrip snapshot={await snapshot} />");
  });
});
