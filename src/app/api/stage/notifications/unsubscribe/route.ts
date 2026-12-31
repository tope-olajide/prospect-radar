import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import {
  stageGuard,
  stageJson,
  supportsStagingBrowserSession,
} from "@/lib/stage-http";
import {
  previewStagingUnsubscribeToken,
  unsubscribeStagingWithToken,
} from "@/modules/notifications/postgres";
import { NotificationValidationError } from "@/modules/notifications/settings";

export const dynamic = "force-dynamic";

const tokenSchema = z.object({ token: z.string().trim().min(1).max(200) }).strict();

export async function GET(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const preview = await previewStagingUnsubscribeToken(getPostgresStagingPool(), token);
  if (!preview.valid) {
    return stageJson({ valid: false }, 404);
  }
  return stageJson(preview);
}

export async function POST(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  if (!supportsStagingBrowserSession(request)) {
    return stageJson({ error: "Invalid origin" }, 403);
  }
  const body = await request.json().catch(() => null);
  const parsed = tokenSchema.safeParse(body);
  if (!parsed.success) {
    return stageJson({ error: "This unsubscribe link is invalid or has expired." }, 422);
  }
  try {
    const result = await unsubscribeStagingWithToken(
      getPostgresStagingPool(),
      parsed.data.token,
    );
    return stageJson({ unsubscribed: true, canceled: result.canceled });
  } catch (error) {
    if (error instanceof NotificationValidationError) {
      return stageJson({ error: error.message, code: error.code }, 422);
    }
    throw error;
  }
}
