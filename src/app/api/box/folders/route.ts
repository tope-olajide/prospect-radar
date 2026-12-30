import { apiError, apiJson } from "@/lib/api-response";
import { resolveWorkspace } from "@/lib/authorization";
import { boxGatewayApiError, boxSetupApiError } from "@/lib/box-http";
import { resolveBoxRoute, BoxGatewayError } from "@/integrations/box";
import {
  getConsent,
  listApprovedFolder,
  recordBoxConnectionState,
  verifyFolderPath,
} from "@/modules/box";

const folderIdPattern = /^[A-Za-z0-9_-]{1,128}$/;

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) return apiError(401, "UNAUTHENTICATED", "Sign in to browse Box folders.");
  const { sqlite, workspaceId } = resolved;
  const requested = new URL(request.url).searchParams.get("folderId");
  if (requested && !folderIdPattern.test(requested)) {
    return apiError(422, "INVALID_FOLDER", "That Box folder identifier is not valid.");
  }
  const consent = getConsent(sqlite, workspaceId);
  const route = await resolveBoxRoute();
  if (!route.client || route.state !== "connected") {
    if (consent) {
      const state = route.state === "restricted" ? "restricted" : route.state === "setup" ? "setup" : "unavailable";
      recordBoxConnectionState(sqlite, workspaceId, state, "BOX_NOT_CONNECTED");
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
    if (consent) {
      const listing = await listApprovedFolder(
        client,
        consent,
        requested ?? consent.rootFolderId,
      );
      recordBoxConnectionState(sqlite, workspaceId, "connected", null);
      return apiJson({
        connected: true,
        state: "connected",
        consent,
        ...listing,
      });
    }
    const folderId = requested ?? "0";
    const path = await verifyFolderPath(client, folderId, "0");
    return apiJson({
      connected: false,
      state: "connected",
      consent: null,
      folder: path[0],
      breadcrumbs: path.slice().reverse(),
      items: await client.listFolder(folderId),
    });
  } catch (error) {
    if (error instanceof BoxGatewayError) {
      if (consent) {
        const state = error.code === "BOX_REAUTH" ? "reauthorization" : error.code === "BOX_RESTRICTED" ? "restricted" : null;
        if (state) recordBoxConnectionState(sqlite, workspaceId, state, error.code);
      }
      return boxGatewayApiError(error);
    }
    throw error;
  }
}
