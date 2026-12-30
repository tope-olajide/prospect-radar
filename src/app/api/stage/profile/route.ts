import { z } from "zod";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { hasValidStageCsrf, stageGuard, stageJson } from "@/lib/stage-http";
import { getStagingSessionFromRequest } from "@/lib/stage-session";
import {
  getStagingProfile,
  listStagingProfileFacts,
  updateStagingProfile,
} from "@/modules/profile/postgres";
import { listStagingTracks } from "@/modules/tracks/postgres";

export const dynamic = "force-dynamic";

const patchSchema = z
  .object({
    displayName: z.string().trim().max(120).nullable().optional(),
    headline: z.string().trim().max(160).nullable().optional(),
    location: z.string().trim().max(160).nullable().optional(),
    timezone: z.string().trim().min(1).max(80).optional(),
    summary: z.string().trim().max(4000).nullable().optional(),
    aiProcessingConsent: z.boolean().optional(),
    expectedVersion: z
      .string()
      .min(1)
      .refine((value) => !Number.isNaN(Date.parse(value)), "Invalid version"),
  })
  .strict();

export async function GET(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;
  const session = await getStagingSessionFromRequest(request);
  if (!session) return stageJson({ error: "Unauthorized" }, 401);

  const pool = getPostgresStagingPool();
  const profile = await getStagingProfile(pool, session.workspaceId);
  if (!profile) return stageJson({ error: "Profile not found" }, 404);
  const [facts, tracks] = await Promise.all([
    listStagingProfileFacts(pool, session.workspaceId),
    listStagingTracks(pool, session.workspaceId),
  ]);
  return stageJson({ profile, facts, tracks });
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
    return stageJson({ error: "Check the profile fields and try again" }, 422);
  }

  const { expectedVersion, ...fields } = parsed.data;
  const pool = getPostgresStagingPool();
  const updated = await updateStagingProfile(
    pool,
    session.workspaceId,
    expectedVersion,
    fields,
  );
  if (updated.kind === "not_found") return stageJson({ error: "Profile not found" }, 404);
  if (updated.kind === "stale") {
    return stageJson({ error: "This profile changed. Reload it before saving." }, 409);
  }

  const [facts, tracks] = await Promise.all([
    listStagingProfileFacts(pool, session.workspaceId),
    listStagingTracks(pool, session.workspaceId),
  ]);
  return stageJson({ profile: updated.profile, facts, tracks });
}
