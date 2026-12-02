import { addComment, listComments } from "@/modules/posts";
import { dbExecutor } from "../../../_lib/executor";
import { readJsonObject, requireString } from "../../../_lib/body";
import { enforceWriteLimit } from "../../../_lib/write-limit";
import { jsonError, requestIdFrom } from "../../../_lib/respond";
import { requireUser, resolveActor } from "../../../_lib/session";

const NO_STORE = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
} as const;

type Context = { params: Promise<{ id: string }> };

/** GET /api/posts/:id/comments — public posts only; followers gate applies. */
export async function GET(request: Request, { params }: Context): Promise<Response> {
  const requestId = requestIdFrom(request.headers);
  try {
    const actor = await resolveActor(request.headers);
    const { id } = await params;
    const result = await listComments(dbExecutor(), id, actor?.userId ?? null);
    return Response.json(result, { headers: NO_STORE });
  } catch (error) {
    return jsonError(error, requestId);
  }
}

/** POST /api/posts/:id/comments — authenticated, rate-limited, read access required. */
export async function POST(request: Request, { params }: Context): Promise<Response> {
  const requestId = requestIdFrom(request.headers);
  try {
    const actor = await requireUser(request.headers);
    await enforceWriteLimit("write:comment", actor.userId);
    const { id } = await params;
    const body = await readJsonObject(request);
    const comment = await addComment(dbExecutor(), id, actor.userId, requireString(body, "body"));
    return Response.json({ comment }, { status: 201, headers: NO_STORE });
  } catch (error) {
    return jsonError(error, requestId);
  }
}
