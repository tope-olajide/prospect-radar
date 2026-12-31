import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { hasValidStageCsrf, stageGuard, stageJson } from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import {
  getStagingNotificationSettings,
  listStagingNotificationDeliveries,
  publicStagingNotificationSettings,
  queueEligibleStagingAlert,
  queueStagingTestEmail,
  requestStagingVerificationEmail,
  saveStagingNotificationPreferences,
} from "@/modules/notifications/postgres";
import { NotificationValidationError } from "@/modules/notifications/settings";

export const dynamic = "force-dynamic";

const patchSchema = z
  .object({
    trackIds: z.array(z.string()).optional(),
    minFit: z.number().optional(),
    exclusions: z.array(z.string()).optional(),
    cadence: z.enum(["immediate", "daily", "weekly"]).optional(),
    timezone: z.string().optional(),
    consent: z.boolean().optional(),
  })
  .strict();

const postSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("request-verification"), email: z.string() }).strict(),
  z.object({ action: z.literal("send-test") }).strict(),
  z.object({ action: z.literal("queue-alert"), opportunityId: z.string().uuid() }).strict(),
]);

function validationFailure(error: unknown) {
  if (error instanceof NotificationValidationError) {
    return stageJson({ error: error.message, code: error.code }, 422);
  }
  throw error;
}

export async function GET(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);

  const pool = getPostgresStagingPool();
  const [settings, deliveries] = await Promise.all([
    getStagingNotificationSettings(pool, session),
    listStagingNotificationDeliveries(pool, session),
  ]);
  return stageJson({
    settings: publicStagingNotificationSettings(settings),
    deliveries,
  });
}

export async function PATCH(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  if (!hasValidStageCsrf(request)) return stageJson({ error: "Invalid CSRF" }, 403);

  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return stageJson({ error: "Check the notification preferences and try again" }, 422);
  }
  const pool = getPostgresStagingPool();
  try {
    const settings = await saveStagingNotificationPreferences(pool, session, parsed.data);
    return stageJson({
      settings: publicStagingNotificationSettings(settings),
      deliveries: await listStagingNotificationDeliveries(pool, session),
    });
  } catch (error) {
    return validationFailure(error);
  }
}

export async function POST(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);
  if (!hasValidStageCsrf(request)) return stageJson({ error: "Invalid CSRF" }, 403);

  const body = await request.json().catch(() => null);
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return stageJson({ error: "Check the request and try again" }, 422);
  }
  const pool = getPostgresStagingPool();
  try {
    if (parsed.data.action === "request-verification") {
      const result = await requestStagingVerificationEmail(
        pool,
        session,
        parsed.data.email,
      );
      return stageJson({
        queuedOutboxId: result.outboxId,
        addressChanged: result.addressChanged,
        settings: publicStagingNotificationSettings(result.settings),
      });
    }
    if (parsed.data.action === "send-test") {
      const result = await queueStagingTestEmail(pool, session);
      return stageJson({ queuedOutboxId: result.outboxId });
    }
    const result = await queueEligibleStagingAlert(pool, session, {
      opportunityId: parsed.data.opportunityId,
    });
    return stageJson(result);
  } catch (error) {
    return validationFailure(error);
  }
}
