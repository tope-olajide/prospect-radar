import { getPostgresStagingPool } from "@/db/postgres/pool";
import { getClientIp } from "@/lib/request-security";
import {
  hasValidStageCsrf,
  stageGuard,
  stageJson,
} from "@/lib/stage-http";
import {
  getStageAuthEmailAdapter,
  isStageAuthEmailAdapterConfigured,
} from "@/modules/auth/email-delivery";
import {
  emailAddressSchema,
  requestEmailVerification,
} from "@/modules/auth/registration";

export async function POST(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;

  const body = await request.json().catch(() => null);
  const email = emailAddressSchema.safeParse(
    body && typeof body === "object" && "email" in body
      ? (body as { email: unknown }).email
      : undefined,
  );
  if (!email.success) {
    return stageJson({ error: "Enter a valid email" }, 422);
  }
  if (!hasValidStageCsrf(request)) {
    return stageJson({ error: "Invalid CSRF" }, 403);
  }
  if (!isStageAuthEmailAdapterConfigured()) {
    return stageJson({ error: "Email verification is not configured" }, 503);
  }

  const result = await requestEmailVerification(getPostgresStagingPool(), {
    email: email.data,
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
  return stageJson({ ok: true });
}
