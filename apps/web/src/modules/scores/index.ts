/**
 * Live scores for the five biggest European leagues.
 *
 * football-data.org v4 is the provider. The module never throws at the page
 * boundary: a missing key hides the strip, and a failed refresh falls back to a
 * recent cached snapshot before it reports `unavailable`, so `/topics` keeps
 * rendering. Tests inject `fetchImpl`; no test or CI run contacts the live API.
 */

export const COMPETITION_ORDER = ["PL", "PD", "SA", "BL1", "FL1"] as const;

export type CompetitionCode = (typeof COMPETITION_ORDER)[number];

const COMPETITION_NAMES: Readonly<Record<CompetitionCode, string>> = {
  PL: "Premier League",
  PD: "La Liga",
  SA: "Serie A",
  BL1: "Bundesliga",
  FL1: "Ligue 1",
};

export type MatchStatus = "live" | "finished" | "scheduled";

export type ScoreMatch = {
  readonly id: string;
  readonly competitionCode: CompetitionCode;
  readonly competitionName: string;
  readonly homeTeam: string;
  readonly awayTeam: string;
  readonly homeScore: number | null;
  readonly awayScore: number | null;
  readonly status: MatchStatus;
  readonly minute: number | null;
  readonly kickoff: string;
};

export type ScoresSnapshot =
  | { readonly kind: "hidden" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "ok"; readonly matches: readonly ScoreMatch[] };

export type GetScoresOptions = {
  readonly fetchImpl?: typeof fetch;
  readonly now?: Date;
  readonly apiKey?: string;
  readonly apiUrl?: string;
  readonly timeoutMs?: number;
  readonly useCache?: boolean;
  readonly cacheTtlMs?: number;
  readonly staleTtlMs?: number;
};

const DEFAULT_API_URL = "https://api.football-data.org/v4";
const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_CACHE_TTL_MS = 75_000;
const DEFAULT_STALE_TTL_MS = 300_000;
const MAX_ROWS = 10;
const DAY_MS = 86_400_000;

type OkSnapshot = Extract<ScoresSnapshot, { readonly kind: "ok" }>;

type CacheEntry = {
  readonly key: string;
  readonly snapshot: OkSnapshot;
  readonly fetchedAt: number;
};

let cache: CacheEntry | null = null;
const inFlight = new Map<string, Promise<ScoresSnapshot>>();

/** Drops the in-process cache and any shared in-flight request. */
export function clearScoresCache(): void {
  cache = null;
  inFlight.clear();
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function text(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function score(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function mapStatus(value: unknown): MatchStatus | null {
  switch (value) {
    case "IN_PLAY":
    case "PAUSED":
      return "live";
    case "FINISHED":
    case "AWARDED":
      return "finished";
    case "SCHEDULED":
    case "TIMED":
      return "scheduled";
    default:
      return null;
  }
}

function competitionCode(value: unknown): CompetitionCode | null {
  return COMPETITION_ORDER.find((code) => code === value) ?? null;
}

function normalizeMatch(raw: unknown): ScoreMatch | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const match = raw as Record<string, unknown>;
  const competition = (match.competition ?? {}) as Record<string, unknown>;
  const code = competitionCode(competition.code);
  const status = mapStatus(match.status);
  const kickoff = text(match.utcDate);
  if (code === null || status === null || kickoff === null || Number.isNaN(Date.parse(kickoff))) {
    return null;
  }

  const home = (match.homeTeam ?? {}) as Record<string, unknown>;
  const away = (match.awayTeam ?? {}) as Record<string, unknown>;
  const homeTeam = text(home.shortName) ?? text(home.name) ?? text(home.tla);
  const awayTeam = text(away.shortName) ?? text(away.name) ?? text(away.tla);
  if (homeTeam === null || awayTeam === null) {
    return null;
  }

  const fullTime = ((match.score ?? {}) as Record<string, unknown>).fullTime as
    | Record<string, unknown>
    | undefined;
  const minute = status === "live" && typeof match.minute === "number" ? match.minute : null;

  return {
    id: String(match.id ?? `${code}-${kickoff}-${homeTeam}-${awayTeam}`),
    competitionCode: code,
    competitionName: text(competition.name) ?? COMPETITION_NAMES[code],
    homeTeam,
    awayTeam,
    homeScore: fullTime ? score(fullTime.home) : null,
    awayScore: fullTime ? score(fullTime.away) : null,
    status,
    minute,
    kickoff,
  };
}

const STATUS_RANK: Readonly<Record<MatchStatus, number>> = {
  live: 0,
  finished: 1,
  scheduled: 2,
};

function compareMatches(a: ScoreMatch, b: ScoreMatch): number {
  const byStatus = STATUS_RANK[a.status] - STATUS_RANK[b.status];
  if (byStatus !== 0) {
    return byStatus;
  }
  const byCompetition =
    COMPETITION_ORDER.indexOf(a.competitionCode) - COMPETITION_ORDER.indexOf(b.competitionCode);
  if (byCompetition !== 0) {
    return byCompetition;
  }
  const byKickoff = Date.parse(a.kickoff) - Date.parse(b.kickoff);
  return a.status === "finished" ? -byKickoff : byKickoff;
}

/**
 * Parses the provider payload. Returns `null` for a malformed payload so the
 * caller can distinguish it from a genuinely empty window.
 */
export function parseScoresPayload(payload: unknown): ScoreMatch[] | null {
  if (typeof payload !== "object" || payload === null) {
    return null;
  }
  const matches = (payload as Record<string, unknown>).matches;
  if (!Array.isArray(matches)) {
    return null;
  }
  return matches
    .map(normalizeMatch)
    .filter((match): match is ScoreMatch => match !== null)
    .sort(compareMatches)
    .slice(0, MAX_ROWS);
}

function resolveKey(options: GetScoresOptions): string | null {
  const raw = options.apiKey !== undefined ? options.apiKey : process.env.FOOTBALL_DATA_API_KEY;
  const key = typeof raw === "string" ? raw.trim() : "";
  return key.length > 0 ? key : null;
}

function resolveUrl(options: GetScoresOptions): string {
  const raw =
    options.apiUrl !== undefined
      ? options.apiUrl
      : (process.env.FOOTBALL_DATA_API_URL ?? DEFAULT_API_URL);
  return raw.replace(/\/+$/, "");
}

type ProviderRequest = {
  readonly apiKey: string;
  readonly url: string;
  readonly fetchImpl: typeof fetch;
  readonly timeoutMs: number;
};

/** One provider round-trip. Never rejects; failures resolve to `unavailable`. */
async function requestProviderSnapshot({
  apiKey,
  url,
  fetchImpl,
  timeoutMs,
}: ProviderRequest): Promise<ScoresSnapshot> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("scores request timed out"));
      }, timeoutMs);
    });
    const request = fetchImpl(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "X-Auth-Token": apiKey,
      },
      signal: controller.signal,
    });
    // The loser of the race must not surface as an unhandled rejection.
    void request.catch(() => {});

    const response = await Promise.race([request, timeout]);
    if (!response.ok) {
      return { kind: "unavailable" };
    }

    const parsed = parseScoresPayload(await response.json());
    if (parsed === null) {
      return { kind: "unavailable" };
    }
    if (parsed.length === 0) {
      return { kind: "hidden" };
    }
    return { kind: "ok", matches: parsed };
  } catch {
    return { kind: "unavailable" };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Fetches the live/recent score window for the top five leagues.
 *
 * Never throws. A fresh cache hit returns immediately, concurrent misses share
 * one upstream request, and a failed refresh serves the last successful
 * snapshot while it is at most `staleTtlMs` old. Only when none of those apply
 * does it resolve to `unavailable`.
 */
export async function getScoresSnapshot(
  options: GetScoresOptions = {},
): Promise<ScoresSnapshot> {
  const apiKey = resolveKey(options);
  if (apiKey === null) {
    return { kind: "hidden" };
  }

  const apiUrl = resolveUrl(options);
  const now = options.now ?? new Date();
  const nowMs = now.getTime();
  const useCache = options.useCache !== false;
  const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  const staleTtlMs = options.staleTtlMs ?? DEFAULT_STALE_TTL_MS;

  const dateFrom = isoDay(new Date(nowMs - DAY_MS));
  const dateTo = isoDay(new Date(nowMs + DAY_MS));
  const cacheKey = `${apiUrl}\n${apiKey}\n${dateFrom}\n${dateTo}`;

  if (useCache) {
    const cached = cache;
    if (cached !== null && cached.key === cacheKey) {
      const age = nowMs - cached.fetchedAt;
      if (age >= 0 && age < cacheTtlMs) {
        return cached.snapshot;
      }
    }
    const shared = inFlight.get(cacheKey);
    if (shared !== undefined) {
      return shared;
    }
  }

  const url = `${apiUrl}/matches?competitions=${COMPETITION_ORDER.join(",")}&dateFrom=${dateFrom}&dateTo=${dateTo}`;
  const request = requestProviderSnapshot({
    apiKey,
    url,
    fetchImpl: options.fetchImpl ?? fetch,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  })
    .then((snapshot) => {
      if (snapshot.kind === "ok") {
        if (useCache) {
          cache = { key: cacheKey, snapshot, fetchedAt: nowMs };
        }
        return snapshot;
      }

      if (snapshot.kind === "unavailable" && useCache) {
        const cached = cache;
        if (cached !== null && cached.key === cacheKey) {
          const age = nowMs - cached.fetchedAt;
          if (age >= 0 && age <= staleTtlMs) {
            return cached.snapshot;
          }
        }
      }

      return snapshot;
    })
    .finally(() => {
      if (useCache) {
        inFlight.delete(cacheKey);
      }
    });

  if (useCache) {
    inFlight.set(cacheKey, request);
  }
  return request;
}
