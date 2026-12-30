import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import {
  ScheduleError,
  listSchedules,
  reconcileSchedule,
  upsertSchedule,
} from "@/modules/settings/schedules";
import { createFlyAutomationClient } from "@/integrations/fly/automations";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    id: z.string().trim().min(1).max(120).optional(),
    cron: z.string().trim().min(1).max(120),
    timezone: z.string().trim().min(1).max(80),
    enabled: z.boolean(),
  })
  .strict();

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view schedules.");
  return apiJson({ schedules: listSchedules(resolved.sqlite, resolved.workspaceId) });
}

export async function PUT(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to update schedules.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Check the cron expression, time zone, and enabled state.");
  try {
    const saved = upsertSchedule(resolved.sqlite, {
      ...parsed.data,
      workspaceId: resolved.workspaceId,
    });
    const reconciled = await reconcileSchedule(
      resolved.sqlite,
      resolved.workspaceId,
      saved.id,
      createFlyAutomationClient(),
    );
    return apiJson({ schedule: reconciled.schedule });
  } catch (error) {
    if (error instanceof ScheduleError) return apiError(error.status, error.code, error.message);
    throw error;
  }
}
