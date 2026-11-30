import { followPublication, unfollowPublication } from "@/modules/posts";
import { dbExecutor } from "../../../_lib/executor";
import { enforceWriteLimit } from "../../../_lib/write-limit";
import { jsonError, requestIdFrom } from "../../../_lib/respond";
import { requireUser } from "../../../_lib/session";

const NO_STORE = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
} as const;

type Context = { params: Promise<{ id: string }> };

/** Idempotent follow: POST /api/publications/:handle/follow (route param is named `id`). */
export async function POST(request: Request, { params }: Context): Promise<Response> {
  const requestId = requestIdFrom(request.headers);
  try {
    const actor = await requireUser(request.headers);
    await enforceWriteLimit("write:follow", actor.userId);
    const { id } = await params;
    const result = await followPublication(dbExecutor(), actor.userId, id);
    return Response.json(result, { headers: NO_STORE });
  } catch (error) {
    return jsonError(error, requestId);
  }
}

/** Idempotent unfollow: DELETE /api/publications/:handle/follow */
export async function DELETE(request: Request, { params }: Context): Promise<Response> {
  const requestId = requestIdFrom(request.headers);
  try {
    const actor = await requireUser(request.headers);
    await enforceWriteLimit("write:follow", actor.userId);
    const { id } = await params;
    const result = await unfollowPublication(dbExecutor(), actor.userId, id);
    return Response.json(result, { headers: NO_STORE });
  } catch (error) {
    return jsonError(error, requestId);
  }
}
