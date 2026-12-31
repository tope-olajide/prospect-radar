import { getPostgresStagingPool } from "@/db/postgres/pool";
import {
  hasValidStageCsrf,
  stageGuard,
  stageJson,
} from "@/lib/stage-http";
import {
  resetPasswordSchema,
  resetPasswordWithToken,
} from "@/modules/auth/registration";

export async function POST(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;

  const body = await request.json().catch(() => null);
  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return stageJson({ error: "Invalid or expired reset link" }, 400);
  }
  if (!hasValidStageCsrf(request)) {
    return stageJson({ error: "Invalid CSRF" }, 403);
  }

  const result = await resetPasswordWithToken(getPostgresStagingPool(), {
    token: parsed.data.token,
    password: parsed.data.password,
  });
  if (result.kind !== "reset") {
    return stageJson({ error: "Invalid or expired reset link" }, 400);
  }
  return stageJson({ ok: true });
}
