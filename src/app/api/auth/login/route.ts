import { getPostgresStagingPool } from "@/db/postgres/pool";
import { getClientIp } from "@/lib/request-security";
import {
  hasValidStageCsrf,
  secureForRequest,
  setStageSessionCookie,
  stageGuard,
  stageJson,
} from "@/lib/stage-http";
import {
  STAGE_CSRF_COOKIE,
  loginSchema,
  loginWithPassword,
} from "@/modules/auth/postgres";

export async function POST(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;

  const body = await request.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return stageJson({ error: "Invalid input" }, 422);
  }
  if (!hasValidStageCsrf(request)) {
    return stageJson({ error: "Invalid CSRF" }, 403);
  }

  const result = await loginWithPassword(getPostgresStagingPool(), {
    identifier: parsed.data.identifier,
    password: parsed.data.password,
    clientIp: getClientIp(request),
  });

  if (result.kind === "throttled") {
    return stageJson(
      { error: "Too many attempts" },
      429,
      { "Retry-After": String(result.retryAfterSeconds) },
    );
  }
  if (result.kind === "invalid") {
    return stageJson({ error: "Invalid credentials" }, 401);
  }

  const response = stageJson({ ok: true });
  const secure = secureForRequest(request);
  setStageSessionCookie(response, result.token, request);
  // Do not reuse the pre-login binding. The workspace form obtains a fresh
  // CSRF token before its first mutation.
  response.cookies.set(STAGE_CSRF_COOKIE, "", {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    secure,
    maxAge: 0,
  });
  return response;
}
