import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearScoresCache,
  getScoresSnapshot,
  type GetScoresOptions,
} from "../src/modules/scores";

const BASE = "https://example.test/v4";
const NOW = new Date("2026-03-07T12:00:00Z");
const TTL = 75_000;
const STALE = 300_000;

const PAYLOAD = {
  matches: [
    {
      id: 1,
      utcDate: "2026-03-07T11:00:00Z",
      status: "IN_PLAY",
      minute: 20,
      competition: { code: "PL", name: "Premier League" },
      homeTeam: { name: "Arsenal", shortName: "Arsenal" },
      awayTeam: { name: "Chelsea", shortName: "Chelsea" },
      score: { fullTime: { home: 1, away: 0 } },
    },
  ],
};

function okFetch() {
  return vi.fn(async () => new Response(JSON.stringify(PAYLOAD), { status: 200 }));
}

function failingFetch(status = 429) {
  return vi.fn(async () => new Response("rate limited", { status }));
}

function options(fetchImpl: typeof fetch, overrides: Partial<GetScoresOptions> = {}): GetScoresOptions {
  return {
    apiKey: "cache-test-key",
    apiUrl: BASE,
    now: NOW,
    fetchImpl,
    useCache: true,
    cacheTtlMs: TTL,
    staleTtlMs: STALE,
    ...overrides,
  };
}

beforeEach(() => {
  clearScoresCache();
});

afterEach(() => {
  clearScoresCache();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("live scores cache", () => {
  it("serves a fresh cached snapshot without another upstream call", async () => {
    const fetchImpl = okFetch();
    const first = await getScoresSnapshot(options(fetchImpl));
    const second = await getScoresSnapshot(
      options(fetchImpl, { now: new Date(NOW.getTime() + TTL - 1_000) }),
    );

    expect(first.kind).toBe("ok");
    expect(second).toEqual(first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("shares one upstream call across concurrent cold-cache loads", async () => {
    let release!: (response: Response) => void;
    const fetchImpl = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    );

    const first = getScoresSnapshot(options(fetchImpl as unknown as typeof fetch));
    const second = getScoresSnapshot(options(fetchImpl as unknown as typeof fetch));
    const third = getScoresSnapshot(options(fetchImpl as unknown as typeof fetch));

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    release(new Response(JSON.stringify(PAYLOAD), { status: 200 }));

    const results = await Promise.all([first, second, third]);
    expect(results.map((snapshot) => snapshot.kind)).toEqual(["ok", "ok", "ok"]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("falls back to a recent cached snapshot when a refresh is rate-limited", async () => {
    const firstFetch = okFetch();
    const first = await getScoresSnapshot(options(firstFetch));
    expect(first.kind).toBe("ok");

    const limitedFetch = failingFetch(429);
    const fallback = await getScoresSnapshot(
      options(limitedFetch, { now: new Date(NOW.getTime() + TTL + 45_000) }),
    );

    expect(fallback).toEqual(first);
    expect(fallback.kind).toBe("ok");
    expect(limitedFetch).toHaveBeenCalledTimes(1);
  });

  it("falls back to a recent cached snapshot when the provider is unreachable", async () => {
    const firstFetch = okFetch();
    const first = await getScoresSnapshot(options(firstFetch));
    expect(first.kind).toBe("ok");

    const deadFetch = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const fallback = await getScoresSnapshot(
      options(deadFetch as unknown as typeof fetch, {
        now: new Date(NOW.getTime() + TTL + 45_000),
      }),
    );

    expect(fallback).toEqual(first);
  });

  it("does not serve a snapshot beyond the stale window", async () => {
    await getScoresSnapshot(options(okFetch()));
    const limitedFetch = failingFetch(429);
    const result = await getScoresSnapshot(
      options(limitedFetch, { now: new Date(NOW.getTime() + STALE + 1_000) }),
    );

    expect(result).toEqual({ kind: "unavailable" });
  });

  it("shows unavailable when the first request fails and nothing is cached", async () => {
    const result = await getScoresSnapshot(options(failingFetch(429)));
    expect(result).toEqual({ kind: "unavailable" });
  });

  it("replaces the stale snapshot after a successful refresh", async () => {
    const first = await getScoresSnapshot(options(okFetch()));
    expect(first.kind).toBe("ok");

    const freshPayload = {
      matches: [
        {
          ...PAYLOAD.matches[0],
          id: 2,
          minute: 55,
          score: { fullTime: { home: 3, away: 1 } },
        },
      ],
    };
    const freshFetch = vi.fn(
      async () => new Response(JSON.stringify(freshPayload), { status: 200 }),
    );
    const refreshed = await getScoresSnapshot(
      options(freshFetch as unknown as typeof fetch, {
        now: new Date(NOW.getTime() + TTL + 10_000),
      }),
    );
    expect(refreshed.kind).toBe("ok");
    if (refreshed.kind !== "ok") return;
    expect(refreshed.matches[0]?.minute).toBe(55);

    const limitedFetch = failingFetch(503);
    const fallback = await getScoresSnapshot(
      options(limitedFetch, { now: new Date(NOW.getTime() + 2 * TTL + 55_000) }),
    );
    expect(fallback).toEqual(refreshed);
    expect(limitedFetch).toHaveBeenCalledTimes(1);
  });
});
