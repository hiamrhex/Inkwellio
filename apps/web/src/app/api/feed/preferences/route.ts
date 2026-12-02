import { ValidationError } from "@/kernel/errors";
import { getReaderPreferences, updateReaderPreferences } from "@/modules/posts";
import { dbExecutor } from "../../_lib/executor";
import { readJsonObject } from "../../_lib/body";
import { enforceWriteLimit } from "../../_lib/write-limit";
import { jsonError, requestIdFrom } from "../../_lib/respond";
import { requireUser } from "../../_lib/session";

const NO_STORE = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
} as const;

export async function GET(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request.headers);
  try {
    const actor = await requireUser(request.headers);
    const preferences = await getReaderPreferences(dbExecutor(), actor.userId);
    return Response.json(preferences, { headers: NO_STORE });
  } catch (error) {
    return jsonError(error, requestId);
  }
}

/** PATCH /api/feed/preferences — deduplicated curated slugs + default tab. */
export async function PATCH(request: Request): Promise<Response> {
  const requestId = requestIdFrom(request.headers);
  try {
    const actor = await requireUser(request.headers);
    await enforceWriteLimit("write:feed_preferences", actor.userId);
    const body = await readJsonObject(request);
    const topicSlugs =
      body.topicSlugs === undefined
        ? undefined
        : Array.isArray(body.topicSlugs)
          ? body.topicSlugs.filter((s): s is string => typeof s === "string")
          : undefined;
    const defaultTab =
      typeof body.defaultTab === "string" ? (body.defaultTab as "for_you" | "following" | "latest") : undefined;
    if (body.topicSlugs !== undefined && topicSlugs === undefined) {
      throw new ValidationError("topicSlugs must be an array of strings");
    }
    const preferences = await updateReaderPreferences(dbExecutor(), actor.userId, {
      topicSlugs,
      defaultTab,
    });
    return Response.json(preferences, { headers: NO_STORE });
  } catch (error) {
    return jsonError(error, requestId);
  }
}
