import { getPostgresStagingPool } from "@/db/postgres/pool";
import { isPostgresStagingSignupEnabled } from "@/db/postgres/config";
import { getClientIp } from "@/lib/request-security";
import {
  hasValidStageCsrf,
  stageGuard,
  stageJson,
  stageSignupGuard,
} from "@/lib/stage-http";
import {
  getStageAuthEmailAdapter,
  isStageAuthEmailAdapterConfigured,
} from "@/modules/auth/email-delivery";
import {
  registerWithEmail,
  signupSchema,
} from "@/modules/auth/registration";

export async function POST(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const signupUnavailable = stageSignupGuard();
  if (signupUnavailable) return signupUnavailable;
  if (!isPostgresStagingSignupEnabled()) {
    return stageJson({ error: "Registration is disabled" }, 404);
  }

  const body = await request.json().catch(() => null);
  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    return stageJson({ error: "Enter a valid email and password" }, 422);
  }
  if (!hasValidStageCsrf(request)) {
    return stageJson({ error: "Invalid CSRF" }, 403);
  }
  if (!isStageAuthEmailAdapterConfigured()) {
    return stageJson({ error: "Email verification is not configured" }, 503);
  }

  const result = await registerWithEmail(getPostgresStagingPool(), {
    email: parsed.data.email,
    password: parsed.data.password,
    clientIp: getClientIp(request),
    adapter: getStageAuthEmailAdapter(),
  });
  if (result.kind === "throttled") {
    return stageJson(
      { error: "Too many attempts" },
      429,
      { "Retry-After": String(result.retryAfterSeconds) },
    );
  }

  // Created, duplicate and delivery-failure outcomes are indistinguishable at
  // the HTTP boundary. The private log records delivery failures without the
  // address or token.
  return stageJson({ ok: true });
}
