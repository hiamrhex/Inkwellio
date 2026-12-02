import { getFeed, parseFeedTab } from "@/modules/posts";
import { dbExecutor } from "../_lib/executor";
import { jsonError, requestIdFrom, UnauthorizedError } from "../_lib/respond";
import { resolveActor } from "../_lib/session";

/** GET /api/feed — real published posts with visibility locks. */
export async function GET(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request.headers);
  try {
    const actor = await resolveActor(request.headers);
    const url = new URL(request.url);
    const tab = parseFeedTab(url.searchParams.get("tab") ?? undefined);
    // The `following` tab is a personal view, so it needs a session.
    if (tab === "following" && actor === null) throw new UnauthorizedError();
    const topic = url.searchParams.get("topic") ?? undefined;
    const limit = Number(url.searchParams.get("limit") ?? 20);
    const cursor = url.searchParams.get("cursor") ?? undefined;
    const feed = await getFeed(dbExecutor(), {
      actorId: actor?.userId ?? null,
      tab,
      topic,
      limit,
      cursor,
    });
    return Response.json(feed, {
      headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
    });
  } catch (error) {
    return jsonError(error, requestId);
  }
}
