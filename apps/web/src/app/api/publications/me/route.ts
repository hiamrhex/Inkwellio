import { parseVisibility, updatePublicationDefaultVisibility } from "@/modules/posts";
import { dbExecutor } from "../../_lib/executor";
import { readJsonObject } from "../../_lib/body";
import { enforceWriteLimit } from "../../_lib/write-limit";
import { jsonError, requestIdFrom } from "../../_lib/respond";
import { requireUser } from "../../_lib/session";

/** PATCH /api/publications/me — owner-only publication settings. */
export async function PATCH(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request.headers);
  try {
    const actor = await requireUser(request.headers);
    await enforceWriteLimit("write:publication", actor.userId, { structural: true });
    const body = await readJsonObject(request);
    const visibility = parseVisibility(body.defaultVisibility);
    const result = await updatePublicationDefaultVisibility(dbExecutor(), actor.userId, visibility);
    return Response.json(result, {
      headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
    });
  } catch (error) {
    return jsonError(error, requestId);
  }
}
