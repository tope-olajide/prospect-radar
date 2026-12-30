import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { boxGatewayApiError, boxSetupApiError } from "@/lib/box-http";
import { resolveBoxRoute, BoxGatewayError } from "@/integrations/box";
import {
  getConsent,
  recordBoxConnectionState,
  verifySelectedFile,
} from "@/modules/box";
import { createRun, enqueueJob, listRuns } from "@/jobs/store";

const idSchema = z.string().trim().regex(/^[A-Za-z0-9_-]{1,128}$/);

const bodySchema = z
  .object({
    fileIds: z.array(idSchema).min(1).max(100),
    expectedVersions: z.record(idSchema, z.string().trim().min(1).max(128)).optional(),
  })
  .strict();

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view indexing progress.");
  return apiJson({
    runs: listRuns(resolved.sqlite, resolved.workspaceId),
    consent: getConsent(resolved.sqlite, resolved.workspaceId),
  });
}

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to index Box files.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError(422, "INVALID_INPUT", "Choose one or more selected Box files to index.");
  }
  const { fileIds, expectedVersions } = parsed.data;
  const { sqlite, workspaceId } = resolved;
  const consent = getConsent(sqlite, workspaceId);
  if (!consent) {
    return apiError(409, "BOX_NOT_CONNECTED", "Connect Box and choose files before indexing.");
  }
  if (fileIds.some((fileId) => !consent.selectedFileIds.includes(fileId))) {
    return apiError(403, "FILE_NOT_SELECTED", "One or more files were not selected for this workspace.");
  }
  const route = await resolveBoxRoute();
  if (!route.client || route.state !== "connected") {
    recordBoxConnectionState(
      sqlite,
      workspaceId,
      route.state === "restricted" ? "restricted" : "unavailable",
      "BOX_NOT_CONNECTED",
    );
    return boxSetupApiError({
      state: route.state,
      message: route.message,
      setupUrl: route.setupUrl,
      manageUrl: route.reconnectUrl,
    });
  }
  const client = route.client;
  const jobIds: string[] = [];
  try {
    for (const fileId of fileIds) {
      const expectedVersion = expectedVersions?.[fileId];
      let version = expectedVersion ?? "unresolved";
      let fileName = fileId;
      try {
        const file = await verifySelectedFile(client, consent, fileId);
        version = file.versionId;
        fileName = file.name;
      } catch (error) {
        if (error instanceof BoxGatewayError && error.code === "BOX_REAUTH") {
          recordBoxConnectionState(sqlite, workspaceId, "reauthorization", error.code);
          return boxGatewayApiError(error);
        }
        // A failure for one file becomes a failed job; the rest continue.
      }
      const job = enqueueJob(sqlite, {
        workspaceId,
        kind: "box.index",
        payload: {
          boxFileId: fileId,
          fileName,
          boxVersion: version,
          expectedVersion,
        },
        dedupeKey: `box-index:${workspaceId}:${fileId}:${version}`,
      });
      jobIds.push(job.job.id);
    }
    recordBoxConnectionState(sqlite, workspaceId, "connected", null);
    const runId = createRun(sqlite, { workspaceId, kind: "box.index", jobIds });
    return apiJson({ runId, queued: jobIds.length }, 202);
  } catch (error) {
    if (error instanceof BoxGatewayError) {
      const state = error.code === "BOX_REAUTH" ? "reauthorization" : error.code === "BOX_RESTRICTED" ? "restricted" : null;
      if (state) recordBoxConnectionState(sqlite, workspaceId, state, error.code);
      return boxGatewayApiError(error);
    }
    throw error;
  }
}
