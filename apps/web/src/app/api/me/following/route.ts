import { listFollowing } from "@/modules/posts";
import { dbExecutor } from "../../_lib/executor";
import { jsonError, requestIdFrom } from "../../_lib/respond";
import { requireUser } from "../../_lib/session";

/** GET /api/me/following — paginated publications the writer follows. */
export async function GET(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request.headers);
  try {
    const actor = await requireUser(request.headers);
    const url = new URL(request.url);
    const limit = Number(url.searchParams.get("limit") ?? 20);
    const cursor = url.searchParams.get("cursor") ?? undefined;
    const result = await listFollowing(dbExecutor(), actor.userId, limit, cursor);
    return Response.json(result, {
      headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
    });
  } catch (error) {
    return jsonError(error, requestId);
  }
}
