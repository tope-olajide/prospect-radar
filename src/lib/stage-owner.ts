import {
  hasValidStageCsrf,
  stageGuard,
  stageJson,
} from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";

/**
 * Staging-only owner gate for sensitive tenant integration controls. The tenant
 * and user always come from the verified session cookie, never from the body.
 */
export async function requireStageOwner(
  request: Request,
  options: { csrf?: boolean } = {},
): Promise<
  | { session: NonNullable<Awaited<ReturnType<typeof getStagingSessionFromRequest>>>; response?: never }
  | { session?: never; response: ReturnType<typeof stageJson> }
> {
  const unavailable = stageGuard();
  if (unavailable) return { response: unavailable };
  const session = await getStagingSessionFromRequest(request);
  if (!session) {
    return { response: stageJson({ error: "Unauthorized" }, 401) };
  }
  if (session.role !== "owner") {
    return {
      response: stageJson(
        { error: "Only the workspace owner can manage this integration." },
        403,
      ),
    };
  }
  if (options.csrf && !hasValidStageCsrf(request)) {
    return { response: stageJson({ error: "Invalid CSRF" }, 403) };
  }
  return { session };
}

export function isStageOwnerGateFailure(
  value: Awaited<ReturnType<typeof requireStageOwner>>,
): value is { response: ReturnType<typeof stageJson>; session?: never } {
  return "response" in value;
}
