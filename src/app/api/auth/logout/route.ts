import { getPostgresStagingPool } from "@/db/postgres/pool";
import { logEvent } from "@/lib/structured-log";
import { getCookieValue } from "@/lib/request-security";
import {
  hasValidStageCsrf,
  secureForRequest,
  stageGuard,
  stageJson,
} from "@/lib/stage-http";
import {
  STAGE_SESSION_COOKIE,
  clearStageSessionCookie,
} from "@/lib/stage-session";
import {
  resolveStagingSession,
  revokeStagingSession,
} from "@/modules/auth/postgres";

export async function POST(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  if (!hasValidStageCsrf(request)) {
    return stageJson({ error: "Invalid CSRF" }, 403);
  }

  const token = getCookieValue(request, STAGE_SESSION_COOKIE);
  if (token) {
    const session = await resolveStagingSession(getPostgresStagingPool(), token);
    await revokeStagingSession(getPostgresStagingPool(), token);
    if (session) {
      logEvent("stage_logout", {
        userId: session.userId,
        workspaceId: session.workspaceId,
      });
    }
  }

  const response = stageJson({ ok: true });
  clearStageSessionCookie(response, secureForRequest(request));
  return response;
}
