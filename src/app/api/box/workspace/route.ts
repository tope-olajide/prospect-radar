import { z } from "zod";
import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { validateMutationCsrf } from "@/lib/session";
import { boxGatewayApiError, boxSetupApiError } from "@/lib/box-http";
import { resolveBoxRoute, BoxGatewayError, type BoxConnectionState } from "@/integrations/box";
import {
  assertFolderInAccount,
  clearConsent,
  ensureApprovedChildren,
  getConsent,
  persistConsent,
  recordBoxConnectionState,
  updateAutoSave,
  updateOcrConsent,
  updateSelectedFileIds,
  verifyFileInScope,
  type BoxConsent,
} from "@/modules/box";
import { flagDeselectedBoxFiles, listReviewFlags } from "@/modules/evidence/lineage";
import { listRuns } from "@/jobs/store";

const idSchema = z.string().trim().regex(/^[A-Za-z0-9_-]{1,128}$/);

const bodySchema = z
  .object({
    consent: z.boolean().optional(),
    selectedFolderId: idSchema.optional(),
    createStructure: z.boolean().optional(),
    selectedFileIds: z.array(idSchema).max(100).optional(),
    autoSaveEnabled: z.boolean().optional(),
    ocrConsent: z.boolean().optional(),
  })
  .strict();

function connectionFromRoute(state: string): BoxConnectionState {
  return state === "connected" || state === "restricted" || state === "setup"
    ? state
    : "unavailable";
}

function markConnectionError(
  sqlite: Parameters<typeof recordBoxConnectionState>[0],
  workspaceId: string,
  error: unknown,
): void {
  if (error instanceof BoxGatewayError) {
    const state = error.code === "BOX_REAUTH" ? "reauthorization" : error.code === "BOX_RESTRICTED" ? "restricted" : null;
    if (state) recordBoxConnectionState(sqlite, workspaceId, state, error.code);
  }
}

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to view Box settings.");
  const consent = getConsent(resolved.sqlite, resolved.workspaceId);
  return apiJson({
    connected: Boolean(consent),
    consent,
    runs: listRuns(resolved.sqlite, resolved.workspaceId),
    reviewFlags: listReviewFlags(resolved.sqlite, resolved.workspaceId),
  });
}

export async function POST(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to change Box settings.");
  if (!validateMutationCsrf(request)) {
    return apiError(403, "INVALID_CSRF", "This change could not be verified.");
  }
  const body = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return apiError(422, "INVALID_INPUT", "Choose a valid Box folder and consent option.");
  }
  const input = parsed.data;
  const { sqlite, workspaceId } = resolved;

  // A declined grant disconnects locally and never calls Box.
  if (input.consent === false) {
    clearConsent(sqlite, workspaceId);
    return apiJson({ connected: false, consent: null });
  }

  const existing = getConsent(sqlite, workspaceId);
  if (input.selectedFolderId) {
    if (input.consent !== true) {
      return apiError(409, "BOX_CONSENT_REQUIRED", "Confirm Box access before choosing a folder.");
    }
    if (!existing && input.consent !== true) {
      return apiError(422, "BOX_CONSENT_REQUIRED", "Confirm Box access to continue.");
    }
  } else if (input.consent === true && !existing) {
    return apiError(422, "BOX_FOLDER_REQUIRED", "Choose the Box folder this workspace may use.");
  }

  const hasPreferenceUpdate =
    input.selectedFileIds !== undefined ||
    input.autoSaveEnabled !== undefined ||
    input.ocrConsent !== undefined;
  if (!existing && !input.selectedFolderId) {
    return apiError(422, "BOX_FOLDER_REQUIRED", "Choose the Box folder this workspace may use.");
  }
  if (!input.selectedFolderId && !input.createStructure && !hasPreferenceUpdate) {
    return apiError(422, "BOX_NO_CHANGES", "Nothing in the Box settings changed.");
  }

  const needsBoxCall =
    Boolean(input.selectedFolderId) ||
    Boolean(input.createStructure) ||
    input.selectedFileIds !== undefined;
  if (!needsBoxCall) {
    if (!existing) return apiError(409, "BOX_NOT_CONNECTED", "Connect Box first.");
    if (input.autoSaveEnabled !== undefined) {
      updateAutoSave(sqlite, workspaceId, input.autoSaveEnabled);
    }
    if (input.ocrConsent !== undefined) {
      updateOcrConsent(sqlite, workspaceId, input.ocrConsent);
    }
    return apiJson({ connected: true, consent: getConsent(sqlite, workspaceId) });
  }

  const route = await resolveBoxRoute();
  if (!route.client || route.state !== "connected") {
    if (existing) {
      recordBoxConnectionState(sqlite, workspaceId, connectionFromRoute(route.state), "BOX_NOT_CONNECTED");
    }
    return boxSetupApiError({
      state: route.state,
      message: route.message,
      setupUrl: route.setupUrl,
      manageUrl: route.reconnectUrl,
    });
  }
  const client = route.client;

  try {
    let nextAllowed = existing?.allowedFolderIds ?? [];
    let rootFolderId = existing?.rootFolderId ?? "";
    let selectedFileIds = existing?.selectedFileIds ?? [];

    if (input.selectedFolderId) {
      await assertFolderInAccount(client, input.selectedFolderId);
      rootFolderId = input.selectedFolderId;
      nextAllowed = [input.selectedFolderId];
      selectedFileIds =
        existing?.rootFolderId === input.selectedFolderId
          ? (input.selectedFileIds ?? existing.selectedFileIds)
          : (input.selectedFileIds ?? []);
    }
    if (input.createStructure) {
      const parent = input.selectedFolderId ?? rootFolderId;
      if (!parent) return apiError(422, "BOX_FOLDER_REQUIRED", "Choose a folder before creating folders.");
      const created = await ensureApprovedChildren(client, parent, ["Evidence", "Drafts"]);
      nextAllowed = [
        ...new Set([
          ...nextAllowed,
          ...created.map((folder) => folder.id),
        ]),
      ];
    }

    if (input.selectedFileIds !== undefined) {
      const scope = {
        rootFolderId,
        allowedFolderIds: nextAllowed,
        selectedFileIds: input.selectedFileIds,
        consentAt: existing?.consentAt ?? new Date().toISOString(),
        autoSaveEnabled: existing?.autoSaveEnabled ?? false,
        connectionState: "connected" as const,
        lastCheckedAt: null,
        lastErrorCode: null,
        ocrConsent: existing?.ocrConsent ?? false,
      } satisfies BoxConsent;
      for (const fileId of input.selectedFileIds) {
        await verifyFileInScope(client, scope, fileId);
      }
      selectedFileIds = input.selectedFileIds;
    }

    persistConsent(sqlite, {
      workspaceId,
      rootFolderId,
      allowedFolderIds: nextAllowed,
      selectedFileIds,
      autoSaveEnabled: input.autoSaveEnabled ?? existing?.autoSaveEnabled ?? false,
      ocrConsent: input.ocrConsent ?? existing?.ocrConsent ?? false,
      connectionState: "connected",
    });
    const nextSelected = new Set(selectedFileIds);
    const deselected = (existing?.selectedFileIds ?? []).filter((id) => !nextSelected.has(id));
    if (deselected.length > 0) {
      flagDeselectedBoxFiles(sqlite, workspaceId, deselected);
    }
    return apiJson({ connected: true, consent: getConsent(sqlite, workspaceId) });
  } catch (error) {
    markConnectionError(sqlite, workspaceId, error);
    if (error instanceof BoxGatewayError) return boxGatewayApiError(error);
    throw error;
  }
}
