import {
  BoxGatewayError,
  resolveBoxRoute,
  type BoxClient,
} from "@/integrations/box";
import {
  BoxOAuthError,
  type BoxAccount,
  type BoxAuthorizationRequest,
  type BoxCodeExchangeRequest,
  type BoxFolderEntry,
  type BoxOAuthFile,
  type BoxOAuthFolder,
  type BoxOAuthProvider,
  type BoxTokenSet,
} from "./oauth";

export const BOX_CONNECTOR_SUBJECT = "sprite-connector";
export const BOX_CONNECTOR_TOKEN_KEY_ID = "connector";

function mapBoxError(error: unknown): BoxOAuthError {
  if (error instanceof BoxOAuthError) return error;
  if (error instanceof BoxGatewayError) {
    switch (error.code) {
      case "BOX_REAUTH":
        return new BoxOAuthError("BOX_REAUTH", error.message);
      case "BOX_RESTRICTED":
        return new BoxOAuthError("BOX_RESTRICTED", error.message);
      case "BOX_NOT_FOUND":
        return new BoxOAuthError("BOX_NOT_FOUND", error.message);
      case "BOX_RETRYABLE":
        return new BoxOAuthError("BOX_RETRYABLE", error.message, true);
      case "BOX_TOO_LARGE":
        return new BoxOAuthError("BOX_TOO_LARGE", error.message);
      default:
        return new BoxOAuthError("BOX_OAUTH_INVALID_RESPONSE", error.message);
    }
  }
  return new BoxOAuthError(
    "BOX_RETRYABLE",
    "The Box connector could not be reached.",
    true,
  );
}

/**
 * Box provider backed by the organization's Fly Sprite Box connector. The
 * connector gateway injects the Box OAuth credential; no token is stored on
 * the Sprite or in the workspace database. Workspace folder approval and
 * evidence import still happen per workspace through the stage Box flow.
 */
export class ConnectorBoxOAuthProvider implements BoxOAuthProvider {
  readonly connectorBacked = true;
  readonly scopes = ["root_readwrite"];
  readonly redirectUri = "";

  /** Throws a safe domain error unless the org connector is connected. */
  async ensureConnected(): Promise<void> {
    await this.client();
  }

  private async client(): Promise<BoxClient> {
    let route;
    try {
      route = await resolveBoxRoute();
    } catch {
      throw new BoxOAuthError(
        "BOX_RETRYABLE",
        "The Box connector could not be reached.",
        true,
      );
    }
    if (route.state === "connected" && route.client) return route.client;
    if (route.state === "restricted") {
      throw new BoxOAuthError("BOX_RESTRICTED", route.message);
    }
    if (route.state === "setup") {
      throw new BoxOAuthError(
        "BOX_OAUTH_UNAVAILABLE",
        "The organization Box connector is not connected yet.",
      );
    }
    throw new BoxOAuthError("BOX_RETRYABLE", route.message, true);
  }

  authorizationUrl(_request: BoxAuthorizationRequest): string {
    throw new BoxOAuthError(
      "BOX_OAUTH_UNAVAILABLE",
      "The organization Box connector does not use per-workspace OAuth.",
    );
  }

  async exchangeCode(_request: BoxCodeExchangeRequest): Promise<BoxTokenSet> {
    throw new BoxOAuthError(
      "BOX_OAUTH_UNAVAILABLE",
      "The organization Box connector does not use per-workspace OAuth.",
    );
  }

  async getAccount(): Promise<BoxAccount> {
    return {
      id: BOX_CONNECTOR_SUBJECT,
      email: null,
      name: "Organization Box connector",
    };
  }

  async getFolder(_accessToken: string, folderId: string): Promise<BoxOAuthFolder> {
    try {
      const client = await this.client();
      const folder = await client.getFolder(folderId, "list");
      return { id: folder.id, name: folder.name, parentId: folder.parentId };
    } catch (error) {
      throw mapBoxError(error);
    }
  }

  async listFolder(_accessToken: string, folderId: string): Promise<BoxFolderEntry[]> {
    try {
      const client = await this.client();
      const items = await client.listFolder(folderId);
      return items.map((item) => ({
        type: item.type,
        id: item.id,
        name: item.name,
        parentId: item.parentId,
        size: item.size,
        mime: item.mime,
        versionId: item.versionId,
      }));
    } catch (error) {
      throw mapBoxError(error);
    }
  }

  async getFile(_accessToken: string, fileId: string): Promise<BoxOAuthFile> {
    try {
      const client = await this.client();
      const file = await client.getFile(fileId);
      return {
        id: file.id,
        name: file.name,
        size: file.size,
        mime: file.mime,
        versionId: file.versionId,
        parentId: file.parentId,
        modifiedAt: file.modifiedAt,
      };
    } catch (error) {
      throw mapBoxError(error);
    }
  }

  async downloadFile(_accessToken: string, fileId: string): Promise<Buffer> {
    try {
      const client = await this.client();
      const downloaded = await client.downloadFile(fileId);
      return downloaded.bytes;
    } catch (error) {
      throw mapBoxError(error);
    }
  }

  async revoke(): Promise<void> {
    // The connector connection is shared and managed in Fly. A workspace
    // disconnect only revokes local workspace access.
  }
}

export function isConnectorBoxProvider(
  provider: BoxOAuthProvider,
): provider is ConnectorBoxOAuthProvider {
  return provider instanceof ConnectorBoxOAuthProvider;
}
