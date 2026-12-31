import { getPostgresStagingPool } from "@/db/postgres/pool";
import {
  hasValidStageCsrf,
  stageGuard,
  stageJson,
} from "@/lib/stage-http";
import {
  authTokenSchema,
  verifyEmailToken,
} from "@/modules/auth/registration";

export async function POST(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;

  const body = await request.json().catch(() => null);
  const parsed = authTokenSchema.safeParse(body);
  if (!parsed.success) {
    return stageJson({ error: "Invalid or expired verification link" }, 400);
  }
  if (!hasValidStageCsrf(request)) {
    return stageJson({ error: "Invalid CSRF" }, 403);
  }

  const result = await verifyEmailToken(getPostgresStagingPool(), {
    token: parsed.data.token,
  });
  if (result.kind !== "verified") {
    return stageJson({ error: "Invalid or expired verification link" }, 400);
  }
  return stageJson({ ok: true });
}
