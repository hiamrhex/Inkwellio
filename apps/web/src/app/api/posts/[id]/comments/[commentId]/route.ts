import { deleteComment } from "@/modules/posts";
import { dbExecutor } from "../../../../_lib/executor";
import { enforceWriteLimit } from "../../../../_lib/write-limit";
import { jsonError, requestIdFrom } from "../../../../_lib/respond";
import { requireUser } from "../../../../_lib/session";

type Context = { params: Promise<{ id: string; commentId: string }> };

/** DELETE /api/posts/:id/comments/:commentId — author or publication owner only. */
export async function DELETE(request: Request, { params }: Context): Promise<Response> {
  const requestId = requestIdFrom(request.headers);
  try {
    const actor = await requireUser(request.headers);
    await enforceWriteLimit("write:comment", actor.userId);
    const { id, commentId } = await params;
    const result = await deleteComment(dbExecutor(), id, commentId, actor.userId);
    return Response.json(result, {
      headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
    });
  } catch (error) {
    return jsonError(error, requestId);
  }
}
