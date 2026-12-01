import { getPool, type HealthProbeClient, type HealthProbePool } from "@/kernel/db";

/**
 * Checks database health via SELECT 1 with a strict 5-second timeout (A11, B3).
 *
 * The leak this guards: if `pool.connect()` resolves and the `SELECT 1` then
 * times out, a plain `Promise.race` never runs the `finally`, so that pooled
 * client is never released. Five leaked clients exhaust the pool (`max: 5`)
 * and the whole application hangs on its next query — the health check that is
 * meant to detect an unhealthy database causes the outage instead.
 *
 * `pool` is injectable so the leak can be proven in a test without a socket.
 */
export async function checkDatabaseHealth(
  timeoutMs = 5000,
  pool?: HealthProbePool,
): Promise<boolean> {
  if (!process.env.DATABASE_URL) {
    return false;
  }

  let timedOut = false;
  let client: HealthProbeClient;
  try {
    // Resolved lazily: a default of `getPool()` would throw while building the
    // arguments, before the DATABASE_URL guard above could answer 503.
    const connectPromise = (pool ?? getPool()).connect().then((acquired) => {
      if (timedOut) {
        try {
          acquired.release();
        } catch {
          // Best-effort cleanup when the pool has already closed.
        }
      }
      return acquired;
    });
    // Prevent an unhandled rejection if connect() rejects after timing out.
    void connectPromise.catch(() => undefined);

    client = await raceWithTimeout(
      connectPromise,
      timeoutMs,
      "Health check DB timeout",
    );
  } catch {
    // Never connected, or gave up: mark timedOut so a late connect() still releases.
    timedOut = true;
    return false;
  }

  try {
    const queryPromise = client.query("SELECT 1");
    void queryPromise.catch(() => undefined);
    await raceWithTimeout(
      queryPromise,
      timeoutMs,
      "Health check DB timeout",
    );
    return true;
  } catch {
    return false;
  } finally {
    // Runs on both outcomes, so a slow query cannot strand a pooled client.
    client.release();
  }
}

async function raceWithTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  message: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
  });

  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Health check endpoint matching A11:
 * `/api/health`, a `SELECT 1` with a 5 second limit, reported only
 * through status 200 or 503, minimal body.
 */
export async function GET(): Promise<Response> {
  const healthy = await checkDatabaseHealth(5000);
  const status = healthy ? 200 : 503;
  const body = healthy ? { status: "ok" } : { status: "unavailable" };

  return Response.json(body, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}