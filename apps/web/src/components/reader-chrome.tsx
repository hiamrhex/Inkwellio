import type { ReactNode } from "react";
import { headers } from "next/headers";
import { SiteShell } from "./site-shell";
import { WorkspaceShell } from "./workspace-shell";
import { resolveStudioSession } from "./studio/server-data";

type ReaderPath = "/topics" | "/search";

/**
 * Server-side shell switch for reader routes.
 *
 * Guests keep the marketing-free `SiteShell` header; a signed-in reader gets the
 * unified app sidebar. The session is resolved here, never trusted from the
 * router cache, and this component must sit inside a Suspense boundary because
 * it reads `headers()`.
 */
export async function ReaderChrome({
  activePath,
  children,
}: {
  readonly activePath: ReaderPath;
  readonly children?: ReactNode;
}) {
  const session = await resolveStudioSession(await headers());
  if (session === null) {
    return <SiteShell activePath={activePath}>{children}</SiteShell>;
  }
  return <WorkspaceShell activePath={activePath}>{children}</WorkspaceShell>;
}
