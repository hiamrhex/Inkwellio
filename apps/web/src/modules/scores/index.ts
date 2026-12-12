/**
 * Live scores for the five biggest European leagues.
 *
 * football-data.org v4 is the provider. The module never throws at the page
 * boundary: a missing key hides the strip, and any provider problem resolves to
 * `unavailable` so `/topics` keeps rendering. Tests inject `fetchImpl`; no test
 * or CI run contacts the live API.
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
};

const DEFAULT_API_URL = "https://api.football-data.org/v4";
const DEFAULT_TIMEOUT_MS = 5_000;
const CACHE_MS = 60_000;
const MAX_ROWS = 10;
const DAY_MS = 86_400_000;

type CacheEntry = {
  readonly key: string;
  readonly snapshot: ScoresSnapshot;
  readonly expiresAt: number;
};

let cache: CacheEntry | null = null;

/** Drops the in-process cache. Exported for tests and manual verification. */
export function clearScoresCache(): void {
  cache = null;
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

/**
 * Fetches the live/recent score window for the top five leagues.
 *
 * Never throws: every failure resolves to `{ kind: "unavailable" }`. The result
 * is cached for 60 seconds only when it contains matches, so an outage is
 * retried on the next request rather than cached as an empty success.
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
  const cacheKey = `${apiUrl}\n${apiKey}`;
  const useCache = options.useCache !== false;

  if (useCache && cache !== null && cache.key === cacheKey && now.getTime() < cache.expiresAt) {
    return cache.snapshot;
  }

  const dateFrom = isoDay(new Date(now.getTime() - DAY_MS));
  const dateTo = isoDay(new Date(now.getTime() + DAY_MS));
  const url = `${apiUrl}/matches?competitions=${COMPETITION_ORDER.join(",")}&dateFrom=${dateFrom}&dateTo=${dateTo}`;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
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

    const snapshot: ScoresSnapshot = { kind: "ok", matches: parsed };
    if (useCache) {
      cache = { key: cacheKey, snapshot, expiresAt: now.getTime() + CACHE_MS };
    }
    return snapshot;
  } catch {
    return { kind: "unavailable" };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
