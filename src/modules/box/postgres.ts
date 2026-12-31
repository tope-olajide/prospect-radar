import { randomUUID, createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  withPostgresTransaction,
  type PostgresTenantContext,
} from "@/db/postgres/pool";
import { isWorkspaceSuspended, WorkspaceSuspendedError } from "@/modules/admin/workspace-status";
import {
  BoxOAuthError,
  boxOAuthConfigurationFromEnv,
  HttpBoxOAuthProvider,
  type BoxOAuthProvider,
} from "@/integrations/box/oauth";
import {
  BOX_CONNECTOR_SUBJECT,
  BOX_CONNECTOR_TOKEN_KEY_ID,
  ConnectorBoxOAuthProvider,
  isConnectorBoxProvider,
} from "@/integrations/box/connector-provider";
import { parseDocument, ParserError } from "@/modules/evidence/parsers";
import { LocalBrowserBoxProviderDouble } from "@/integrations/box/oauth-test-double";
import {
  decryptIntegrationSecret,
  encryptIntegrationSecret,
  generatePkceVerifier,
  getBoxTokenKeyring,
  hashOAuthState,
  isBoxTokenEncryptionConfigured,
  pkceChallenge,
  rotateIntegrationSecret,
} from "@/modules/security/token-keyring";

export const BOX_STAGING_ENABLED = () => process.env.BOX_STAGING_ENABLED === "true";

export const BOX_SHARED_CONNECTOR_RESTRICTED_MESSAGE =
  "The shared Box connection is limited to the trusted owner workspace until per-workspace Box OAuth is available. Manual profile and evidence entry remain available.";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Workspace IDs allowed to use the organization-wide Box connector. The list
 * is server-only configuration; an empty or missing list fails closed, so no
 * workspace can reach the shared Box account until an operator explicitly
 * trusts it. Per-workspace OAuth providers are not subject to this allowlist.
 */
function sharedConnectorWorkspaceIds(): Set<string> {
  return new Set(
    (process.env.BOX_SHARED_CONNECTOR_WORKSPACE_IDS ?? "")
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter((value) => UUID_PATTERN.test(value)),
  );
}

export function isBoxConnectorAllowedForWorkspace(workspaceId: string): boolean {
  return sharedConnectorWorkspaceIds().has(workspaceId.trim().toLowerCase());
}

function assertBoxProviderAllowed(
  workspaceId: string,
  provider: BoxOAuthProvider,
): void {
  if (
    isConnectorBoxProvider(provider) &&
    !isBoxConnectorAllowedForWorkspace(workspaceId)
  ) {
    throw new BoxOAuthError(
      "BOX_RESTRICTED",
      BOX_SHARED_CONNECTOR_RESTRICTED_MESSAGE,
    );
  }
}

/**
 * True when the shared connector is active, this workspace is outside its
 * allowlist, and no personal OAuth provider is configured. Personal OAuth is
 * deliberately not subject to the shared-connector allowlist.
 */
export function boxStagingRestrictedForWorkspace(workspaceId: string): boolean {
  const shared = sharedConnectorBoxProvider();
  if (!shared) return false;
  return (
    !isBoxConnectorAllowedForWorkspace(workspaceId) &&
    perWorkspaceBoxOAuthProvider() === null
  );
}

export type BoxWorkspaceAccessMode =
  | "personal_oauth"
  | "trusted_connector"
  | "restricted"
  | "unavailable";

/**
 * Resolve how this workspace reaches Box. A trusted workspace keeps the
 * operator-managed shared connector. Every other workspace can only use its
 * own Box OAuth authorization; the shared connector is never a fallback for
 * customer workspaces.
 */
export function boxWorkspaceAccessMode(
  workspaceId: string,
): BoxWorkspaceAccessMode {
  if (!BOX_STAGING_ENABLED()) return "unavailable";
  if (boxStagingRestrictedForWorkspace(workspaceId)) return "restricted";
  const provider = getStagingBoxProvider(workspaceId);
  if (!provider) return "unavailable";
  return isConnectorBoxProvider(provider) ? "trusted_connector" : "personal_oauth";
}

export type BoxConnectionStatus =
  | "connected"
  | "reauth_required"
  | "revoked"
  | "legacy";

export interface StagingBoxConnectionDto {
  id: string;
  providerEmail: string | null;
  status: BoxConnectionStatus;
  scopes: string[];
  expiresAt: string | null;
  connectedAt: string | null;
  updatedAt: string;
  revokedAt: string | null;
  folders: Array<{
    id: string;
    name: string;
    parentId: string | null;
  }>;
}

export interface BoxImportResult {
  fileId: string;
  name: string;
  status: "indexed" | "failed";
  evidenceFileId: string;
  itemCount: number;
  error?: string;
}

export interface BoxOAuthCallbackInput {
  state: string;
  code: string;
}

type ConnectionRow = {
  id: string;
  workspace_id: string;
  owner_user_id: string;
  provider_subject: string;
  provider_email: string | null;
  encrypted_access_token: string;
  encrypted_refresh_token: string | null;
  token_key_id: string;
  scopes_json: unknown;
  status: BoxConnectionStatus;
  expires_at: Date | null;
  connected_at: Date | null;
  created_at: Date;
  updated_at: Date;
  revoked_at: Date | null;
};

type FolderRow = {
  id: string;
  provider_folder_id: string;
  name: string;
  parent_folder_id: string | null;
};

const CONNECTION_COLUMNS = `id, workspace_id, owner_user_id, provider_subject,
  provider_email, encrypted_access_token, encrypted_refresh_token, token_key_id,
  scopes_json, status, expires_at, connected_at, created_at, updated_at, revoked_at`;

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function accessContext(workspaceId: string, providerSubject: string): string {
  return `box.access:${workspaceId}:${providerSubject}`;
}

function refreshContext(workspaceId: string, providerSubject: string): string {
  return `box.refresh:${workspaceId}:${providerSubject}`;
}

function pkceContext(stateId: string): string {
  return `box.pkce:${stateId}`;
}

function toConnectionDto(
  row: ConnectionRow,
  folders: Array<{ provider_folder_id: string; name: string; parent_folder_id: string | null }>,
): StagingBoxConnectionDto {
  return {
    id: row.id,
    providerEmail: row.provider_email,
    status: row.status,
    scopes: stringArray(row.scopes_json),
    expiresAt: row.expires_at?.toISOString() ?? null,
    connectedAt: row.connected_at?.toISOString() ?? null,
    updatedAt: row.updated_at.toISOString(),
    revokedAt: row.revoked_at?.toISOString() ?? null,
    folders: folders.map((folder) => ({
      id: folder.provider_folder_id,
      name: folder.name,
      parentId: folder.parent_folder_id,
    })),
  };
}

let localBrowserBoxProvider: LocalBrowserBoxProviderDouble | null = null;
let connectorBoxProvider: ConnectorBoxOAuthProvider | null = null;

function sharedConnectorBoxProvider(): BoxOAuthProvider | null {
  if (!BOX_STAGING_ENABLED()) return null;
  if (process.env.PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED !== "true") return null;
  connectorBoxProvider ??= new ConnectorBoxOAuthProvider();
  return connectorBoxProvider;
}

function perWorkspaceBoxOAuthProvider(): BoxOAuthProvider | null {
  if (!BOX_STAGING_ENABLED()) return null;
  if (!isBoxTokenEncryptionConfigured()) return null;
  if (process.env.BOX_STAGING_TEST_DOUBLE === "true") {
    const redirectUri = process.env.BOX_OAUTH_REDIRECT_URI ?? "";
    if (
      !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api\/box\/callback$/.test(
        redirectUri,
      )
    ) {
      return null;
    }
    localBrowserBoxProvider ??= new LocalBrowserBoxProviderDouble(redirectUri);
    return localBrowserBoxProvider;
  }
  const configuration = boxOAuthConfigurationFromEnv();
  return configuration ? new HttpBoxOAuthProvider(configuration) : null;
}

export function getStagingBoxProvider(
  workspaceId: string,
): BoxOAuthProvider | null {
  if (!BOX_STAGING_ENABLED()) return null;
  const shared = sharedConnectorBoxProvider();
  if (shared && isBoxConnectorAllowedForWorkspace(workspaceId)) return shared;
  const personal = perWorkspaceBoxOAuthProvider();
  if (personal) return personal;
  // A restricted workspace keeps the shared provider only so existing
  // operations can return the stable BOX_RESTRICTED response and clean up
  // local connection state. Every provider operation still asserts access.
  return shared;
}

export function boxStagingConfigured(workspaceId: string): boolean {
  const mode = boxWorkspaceAccessMode(workspaceId);
  return mode === "personal_oauth" || mode === "trusted_connector";
}

async function loadConnection(
  client: PoolClient,
  workspaceId: string,
  connectionId: string,
): Promise<ConnectionRow | null> {
  const result = await client.query<ConnectionRow>(
    `SELECT ${CONNECTION_COLUMNS}
       FROM box_connections
      WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, connectionId],
  );
  return result.rows[0] ?? null;
}

export async function listStagingBoxConnections(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<StagingBoxConnectionDto[]> {
  if (boxStagingRestrictedForWorkspace(tenant.workspaceId)) return [];
  return withPostgresTransaction(pool, tenant, async (client) => {
    const connections = await client.query<ConnectionRow>(
      `SELECT ${CONNECTION_COLUMNS}
         FROM box_connections
        WHERE workspace_id = $1
        ORDER BY updated_at DESC`,
      [tenant.workspaceId],
    );
    const folders = await client.query<FolderRow & { connection_id: string }>(
      `SELECT id, connection_id, provider_folder_id, name, parent_folder_id
         FROM box_folders
        WHERE workspace_id = $1
        ORDER BY selected_at DESC`,
      [tenant.workspaceId],
    );
    return connections.rows.map((connection) =>
      toConnectionDto(
        connection,
        folders.rows.filter((folder) => folder.connection_id === connection.id),
      ),
    );
  });
}

export async function beginStagingBoxConnect(
  pool: Pool,
  tenant: PostgresTenantContext,
  provider: BoxOAuthProvider,
  now = new Date(),
): Promise<{ authorizationUrl: string; expiresAt: string }> {
  assertBoxProviderAllowed(tenant.workspaceId, provider);
  if (isConnectorBoxProvider(provider)) {
    await provider.ensureConnected();
    const connectionId = randomUUID();
    const saved = await withPostgresTransaction(pool, tenant, async (client) => {
      const result = await client.query<ConnectionRow>(
        `INSERT INTO box_connections
           (id, workspace_id, owner_user_id, provider_subject, provider_email,
            encrypted_access_token, encrypted_refresh_token, token_key_id,
            scopes_json, status, expires_at, connected_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, NULL, 'connector', NULL, $5, $6, 'connected',
                 NULL, $7, $7, $7)
         ON CONFLICT (workspace_id, provider_subject) DO UPDATE SET
           owner_user_id = EXCLUDED.owner_user_id,
           provider_email = NULL,
           encrypted_access_token = 'connector',
           encrypted_refresh_token = NULL,
           token_key_id = EXCLUDED.token_key_id,
           scopes_json = EXCLUDED.scopes_json,
           status = 'connected',
           expires_at = NULL,
           connected_at = COALESCE(box_connections.connected_at, EXCLUDED.connected_at),
           updated_at = EXCLUDED.updated_at,
           revoked_at = NULL
         RETURNING ${CONNECTION_COLUMNS}`,
        [
          connectionId,
          tenant.workspaceId,
          tenant.userId,
          BOX_CONNECTOR_SUBJECT,
          BOX_CONNECTOR_TOKEN_KEY_ID,
          JSON.stringify(provider.scopes),
          now,
        ],
      );
      return result.rows[0];
    });
    if (!saved) {
      throw new BoxOAuthError(
        "BOX_OAUTH_INVALID_RESPONSE",
        "Box connection was not saved.",
      );
    }
    return {
      authorizationUrl: "/workspace/box?box=connected",
      expiresAt: now.toISOString(),
    };
  }
  const state = randomUUID() + "." + randomUUID();
  const stateId = randomUUID();
  const verifier = generatePkceVerifier();
  const encrypted = encryptIntegrationSecret(verifier, pkceContext(stateId));
  const expiresAt = new Date(now.getTime() + 10 * 60 * 1000);

  await withPostgresTransaction(pool, tenant, async (client) => {
    await client.query(
      `INSERT INTO box_oauth_states
         (id, workspace_id, user_id, state_hash, encrypted_code_verifier,
          token_key_id, redirect_uri, scopes_json, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        stateId,
        tenant.workspaceId,
        tenant.userId,
        hashOAuthState(state),
        encrypted.ciphertext,
        encrypted.keyId,
        provider.redirectUri,
        JSON.stringify(provider.scopes),
        expiresAt,
        now,
      ],
    );
  });

  return {
    authorizationUrl: provider.authorizationUrl({
      state,
      codeChallenge: pkceChallenge(verifier),
    }),
    expiresAt: expiresAt.toISOString(),
  };
}

type ConsumedOAuthState = {
  id: string;
  redirectUri: string;
  scopes: string[];
  encryptedVerifier: string;
  tokenKeyId: string;
};

async function consumeOAuthState(
  pool: Pool,
  tenant: PostgresTenantContext,
  state: string,
  now: Date,
): Promise<ConsumedOAuthState> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<{
      id: string;
      user_id: string;
      workspace_id: string;
      encrypted_code_verifier: string;
      token_key_id: string;
      redirect_uri: string;
      scopes_json: unknown;
      expires_at: Date;
      consumed_at: Date | null;
    }>(
      `SELECT id, user_id, workspace_id, encrypted_code_verifier, token_key_id,
              redirect_uri, scopes_json, expires_at, consumed_at
         FROM box_oauth_states
        WHERE state_hash = $1
          AND workspace_id = $2
          AND user_id = $3
        FOR UPDATE`,
      [hashOAuthState(state), tenant.workspaceId, tenant.userId],
    );
    const row = result.rows[0];
    if (!row || row.consumed_at || row.expires_at.getTime() <= now.getTime()) {
      throw new BoxOAuthError(
        "BOX_OAUTH_DENIED",
        "The Box authorization request is invalid, expired or already used.",
      );
    }
    await client.query(
      "UPDATE box_oauth_states SET consumed_at = $1 WHERE id = $2",
      [now, row.id],
    );
    return {
      id: row.id,
      redirectUri: row.redirect_uri,
      scopes: stringArray(row.scopes_json),
      encryptedVerifier: row.encrypted_code_verifier,
      tokenKeyId: row.token_key_id,
    };
  });
}

function connectionTokens(
  connection: ConnectionRow,
): { accessToken: string; refreshToken: string | null } {
  if (connection.token_key_id === BOX_CONNECTOR_TOKEN_KEY_ID) {
    // Connector-backed connections hold no provider token on the Sprite; the
    // gateway injects the organization credential per request.
    return { accessToken: "", refreshToken: null };
  }
  const accessToken = decryptIntegrationSecret(
    {
      ciphertext: connection.encrypted_access_token,
      keyId: connection.token_key_id,
    },
    accessContext(connection.workspace_id, connection.provider_subject),
  );
  const refreshToken = connection.encrypted_refresh_token
    ? decryptIntegrationSecret(
        {
          ciphertext: connection.encrypted_refresh_token,
          keyId: connection.token_key_id,
        },
        refreshContext(connection.workspace_id, connection.provider_subject),
      )
    : null;
  return { accessToken, refreshToken };
}

export async function completeStagingBoxConnect(
  pool: Pool,
  tenant: PostgresTenantContext,
  provider: BoxOAuthProvider,
  input: BoxOAuthCallbackInput,
  now = new Date(),
): Promise<StagingBoxConnectionDto> {
  assertBoxProviderAllowed(tenant.workspaceId, provider);
  const consumed = await consumeOAuthState(pool, tenant, input.state, now);
  const verifier = decryptIntegrationSecret(
    {
      ciphertext: consumed.encryptedVerifier,
      keyId: consumed.tokenKeyId,
    },
    pkceContext(consumed.id),
  );
  const tokens = await provider.exchangeCode({
    code: input.code,
    codeVerifier: verifier,
  });
  if (
    !tokens.scopes.includes("root_readonly") ||
    tokens.scopes.some((scope) => !provider.scopes.includes(scope))
  ) {
    throw new BoxOAuthError(
      "BOX_RESTRICTED",
      "Box did not grant only the required read-only scopes.",
    );
  }
  const account = await provider.getAccount(tokens.accessToken);
  const access = encryptIntegrationSecret(
    tokens.accessToken,
    accessContext(tenant.workspaceId, account.id),
  );
  const refresh = tokens.refreshToken
    ? encryptIntegrationSecret(
        tokens.refreshToken,
        refreshContext(tenant.workspaceId, account.id),
      )
    : null;
  const connectionId = randomUUID();
  const expiresAt = new Date(now.getTime() + tokens.expiresInSeconds * 1000);

  const row = await withPostgresTransaction(pool, tenant, async (client) => {
    const saved = await client.query<ConnectionRow>(
      `INSERT INTO box_connections
         (id, workspace_id, owner_user_id, provider_subject, provider_email,
          encrypted_access_token, encrypted_refresh_token, token_key_id,
          scopes_json, status, expires_at, connected_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'connected', $10, $11, $11, $11)
       ON CONFLICT (workspace_id, provider_subject) DO UPDATE SET
         owner_user_id = EXCLUDED.owner_user_id,
         provider_email = EXCLUDED.provider_email,
         encrypted_access_token = EXCLUDED.encrypted_access_token,
         encrypted_refresh_token = EXCLUDED.encrypted_refresh_token,
         token_key_id = EXCLUDED.token_key_id,
         scopes_json = EXCLUDED.scopes_json,
         status = 'connected',
         expires_at = EXCLUDED.expires_at,
         connected_at = EXCLUDED.connected_at,
         updated_at = EXCLUDED.updated_at,
         revoked_at = NULL
       RETURNING ${CONNECTION_COLUMNS}`,
      [
        connectionId,
        tenant.workspaceId,
        tenant.userId,
        account.id,
        account.email,
        access.ciphertext,
        refresh?.ciphertext ?? null,
        access.keyId,
        JSON.stringify(tokens.scopes),
        expiresAt,
        now,
      ],
    );
    return saved.rows[0];
  });
  if (!row) throw new BoxOAuthError("BOX_OAUTH_INVALID_RESPONSE", "Box connection was not saved.");
  return toConnectionDto(row, []);
}

async function getConnectionAndToken(
  pool: Pool,
  tenant: PostgresTenantContext,
  connectionId: string,
  now = new Date(),
): Promise<{ connection: ConnectionRow; accessToken: string }> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const connection = await loadConnection(client, tenant.workspaceId, connectionId);
    if (!connection) {
      throw new BoxOAuthError("BOX_NOT_FOUND", "That Box connection is not available.");
    }
    if (connection.status !== "connected") {
      throw new BoxOAuthError(
        "BOX_REAUTH",
        connection.status === "revoked"
          ? "This Box connection has been disconnected."
          : "Reconnect Box before using this connection.",
      );
    }
    if (connection.expires_at && connection.expires_at.getTime() <= now.getTime()) {
      throw new BoxOAuthError("BOX_REAUTH", "Box access has expired. Reconnect Box.");
    }
    return { connection, accessToken: connectionTokens(connection).accessToken };
  });
}

async function allowedFolders(
  pool: Pool,
  tenant: PostgresTenantContext,
  connectionId: string,
): Promise<Set<string>> {
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<{ provider_folder_id: string }>(
      `SELECT provider_folder_id
         FROM box_folders
        WHERE workspace_id = $1 AND connection_id = $2`,
      [tenant.workspaceId, connectionId],
    );
    return new Set(result.rows.map((row) => row.provider_folder_id));
  });
}

async function assertFolderAllowed(
  provider: BoxOAuthProvider,
  accessToken: string,
  allowed: Set<string>,
  folderId: string,
): Promise<void> {
  if (allowed.size === 0) {
    throw new BoxOAuthError(
      "BOX_RESTRICTED",
      "Choose an approved Box folder before accessing files.",
    );
  }
  let current: string | null = folderId;
  const seen = new Set<string>();
  for (let depth = 0; current && depth < 30; depth += 1) {
    if (seen.has(current)) {
      throw new BoxOAuthError("BOX_RESTRICTED", "Box returned a folder cycle.");
    }
    seen.add(current);
    if (allowed.has(current)) return;
    const folder = await provider.getFolder(accessToken, current);
    current = folder.parentId;
  }
  throw new BoxOAuthError(
    "BOX_RESTRICTED",
    "That Box item is outside this connection's approved folder.",
  );
}

export async function selectStagingBoxFolder(
  pool: Pool,
  tenant: PostgresTenantContext,
  provider: BoxOAuthProvider,
  input: { connectionId: string; folderId: string },
): Promise<StagingBoxConnectionDto> {
  assertBoxProviderAllowed(tenant.workspaceId, provider);
  if (input.folderId === "0" || !/^[A-Za-z0-9_-]{1,128}$/.test(input.folderId)) {
    throw new BoxOAuthError(
      "BOX_RESTRICTED",
      "Choose a specific folder rather than the Box account root.",
    );
  }
  const { connection, accessToken } = await getConnectionAndToken(
    pool,
    tenant,
    input.connectionId,
  );
  const folder = await provider.getFolder(accessToken, input.folderId);
  const saved = await withPostgresTransaction(pool, tenant, async (client) => {
    await client.query(
      `DELETE FROM box_folders
        WHERE workspace_id = $1 AND connection_id = $2`,
      [tenant.workspaceId, input.connectionId],
    );
    await client.query(
      `INSERT INTO box_folders
         (id, workspace_id, connection_id, provider_folder_id, name,
          parent_folder_id, selected_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())`,
      [
        randomUUID(),
        tenant.workspaceId,
        input.connectionId,
        folder.id,
        folder.name,
        folder.parentId,
      ],
    );
    await client.query(
      `UPDATE box_connections
          SET updated_at = now()
        WHERE workspace_id = $1 AND id = $2`,
      [tenant.workspaceId, input.connectionId],
    );
    return loadConnection(client, tenant.workspaceId, input.connectionId);
  });
  if (!saved) throw new BoxOAuthError("BOX_NOT_FOUND", "The Box connection was removed.");
  return toConnectionDto(saved, [
    {
      provider_folder_id: folder.id,
      name: folder.name,
      parent_folder_id: folder.parentId,
    },
  ]);
}

export async function listStagingBoxFolder(
  pool: Pool,
  tenant: PostgresTenantContext,
  provider: BoxOAuthProvider,
  input: { connectionId: string; folderId: string },
) {
  assertBoxProviderAllowed(tenant.workspaceId, provider);
  const { accessToken } = await getConnectionAndToken(pool, tenant, input.connectionId);
  const allowed = await allowedFolders(pool, tenant, input.connectionId);
  if (allowed.size === 0) {
    // Before the owner chooses an allowlisted folder, they may browse their own
    // account root to pick one. File access is never granted by this listing.
    if (input.folderId !== "0") {
      throw new BoxOAuthError(
        "BOX_RESTRICTED",
        "Choose an approved Box folder before accessing files.",
      );
    }
  } else {
    await assertFolderAllowed(provider, accessToken, allowed, input.folderId);
  }
  const entries = await provider.listFolder(accessToken, input.folderId);
  return entries.map((entry) => ({
    type: entry.type,
    id: entry.id,
    name: entry.name,
    parentId: entry.parentId,
    size: entry.size,
    mime: entry.mime,
    versionId: entry.versionId,
  }));
}

type PreparedImport = {
  metadata: Awaited<ReturnType<BoxOAuthProvider["getFile"]>>;
  bytes: Buffer;
  parsed: Awaited<ReturnType<typeof parseDocument>> | null;
  parseError: string | null;
};

export async function importStagingBoxFiles(
  pool: Pool,
  tenant: PostgresTenantContext,
  provider: BoxOAuthProvider,
  input: { connectionId: string; fileIds: string[] },
  now = new Date(),
): Promise<BoxImportResult[]> {
  assertBoxProviderAllowed(tenant.workspaceId, provider);
  const fileIds = [...new Set(input.fileIds)].filter((id) =>
    /^[A-Za-z0-9_-]{1,128}$/.test(id),
  );
  if (fileIds.length === 0 || fileIds.length > 20) {
    throw new BoxOAuthError(
      "BOX_RESTRICTED",
      "Choose between one and twenty valid Box files.",
    );
  }
  const { accessToken } = await getConnectionAndToken(
    pool,
    tenant,
    input.connectionId,
    now,
  );
  const allowed = await allowedFolders(pool, tenant, input.connectionId);

  const prepared: PreparedImport[] = [];
  for (const fileId of fileIds) {
    const metadata = await provider.getFile(accessToken, fileId);
    if (!metadata.parentId) {
      throw new BoxOAuthError(
        "BOX_RESTRICTED",
        "That file has no parent folder and is outside the approved scope.",
      );
    }
    await assertFolderAllowed(provider, accessToken, allowed, metadata.parentId);
    const bytes = await provider.downloadFile(accessToken, fileId);
    if (bytes.byteLength > 10 * 1024 * 1024) {
      throw new BoxOAuthError(
        "BOX_TOO_LARGE",
        "The Box file exceeds the 10 MB import limit.",
      );
    }
    let parsed: Awaited<ReturnType<typeof parseDocument>> | null = null;
    let parseError: string | null = null;
    try {
      parsed = await parseDocument(metadata.name, bytes);
    } catch (error) {
      parseError =
        error instanceof ParserError
          ? error.code
          : "The file could not be transcribed safely.";
    }
    prepared.push({ metadata, bytes, parsed, parseError });
  }

  return withPostgresTransaction(pool, tenant, async (client) => {
    const connection = await loadConnection(
      client,
      tenant.workspaceId,
      input.connectionId,
    );
    if (!connection || connection.status !== "connected") {
      throw new BoxOAuthError("BOX_REAUTH", "Reconnect Box before importing files.");
    }
    const results: BoxImportResult[] = [];
    for (const item of prepared) {
      const { metadata, bytes, parsed, parseError } = item;
      const checksum = createHash("sha256").update(bytes).digest("hex");
      const evidenceFileId = randomUUID();
      const evidenceStatus = parsed ? "indexed" : "failed";
      const saved = await client.query<{ id: string }>(
        `INSERT INTO evidence_files
           (id, workspace_id, box_file_id, box_version, folder_id, name, mime,
            size, checksum, indexed_at, status, last_seen_at, legacy_record_json,
            box_connection_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
                 CASE WHEN $10::boolean THEN $11::timestamptz ELSE NULL END,
                 $12, $13, $14, $15)
         ON CONFLICT (workspace_id, box_file_id, box_version) DO UPDATE SET
           folder_id = EXCLUDED.folder_id,
           name = EXCLUDED.name,
           mime = EXCLUDED.mime,
           size = EXCLUDED.size,
           checksum = EXCLUDED.checksum,
           indexed_at = EXCLUDED.indexed_at,
           status = EXCLUDED.status,
           last_seen_at = EXCLUDED.last_seen_at,
           box_connection_id = EXCLUDED.box_connection_id
         RETURNING id`,
        [
          evidenceFileId,
          tenant.workspaceId,
          metadata.id,
          metadata.versionId,
          metadata.parentId ?? "",
          metadata.name,
          metadata.mime,
          metadata.size,
          checksum,
          Boolean(parsed),
          now,
          evidenceStatus,
          now,
          JSON.stringify({
            source: "box",
            connectionId: input.connectionId,
            providerFileId: metadata.id,
            providerVersionId: metadata.versionId,
          }),
          input.connectionId,
        ],
      );
      const finalId = saved.rows[0]?.id ?? evidenceFileId;
      await client.query(
        `DELETE FROM evidence_items
          WHERE workspace_id = $1 AND evidence_file_id = $2`,
        [tenant.workspaceId, finalId],
      );
      let itemCount = 0;
      if (parsed) {
        for (const segment of parsed.segments) {
          const text = segment.text.trim();
          if (!text) continue;
          await client.query(
            `INSERT INTO evidence_items
               (id, workspace_id, evidence_file_id, type, text,
                source_location_json, confidence, status, content_hash,
                legacy_record_json)
             VALUES ($1, $2, $3, $4, $5, $6, 'imported', 'active', $7, $8)`,
            [
              randomUUID(),
              tenant.workspaceId,
              finalId,
              parsed.format,
              text,
              JSON.stringify(segment.location),
              createHash("sha256").update(text, "utf8").digest("hex"),
              JSON.stringify({ source: "box", format: parsed.format }),
            ],
          );
          itemCount += 1;
        }
      }
      results.push({
        fileId: metadata.id,
        name: metadata.name,
        status: evidenceStatus,
        evidenceFileId: finalId,
        itemCount,
        ...(parseError ? { error: parseError } : {}),
      });
    }
    return results;
  });
}

export async function disconnectStagingBoxConnection(
  pool: Pool,
  tenant: PostgresTenantContext,
  provider: BoxOAuthProvider,
  connectionId: string,
): Promise<StagingBoxConnectionDto> {
  const { connection, accessToken } = await getConnectionAndToken(
    pool,
    tenant,
    connectionId,
  );
  const refreshToken = connectionTokens(connection).refreshToken;
  try {
    await provider.revoke(accessToken);
    if (refreshToken) await provider.revoke(refreshToken);
  } catch {
    // Local revocation is authoritative so a provider outage cannot preserve
    // future access. The provider-side token may still need operator cleanup.
  }
  const saved = await withPostgresTransaction(pool, tenant, async (client) => {
    await client.query(
      `DELETE FROM box_folders
        WHERE workspace_id = $1 AND connection_id = $2`,
      [tenant.workspaceId, connectionId],
    );
    const result = await client.query<ConnectionRow>(
      `UPDATE box_connections
          SET status = 'revoked',
              encrypted_access_token = '',
              encrypted_refresh_token = NULL,
              token_key_id = 'revoked',
              scopes_json = '[]'::jsonb,
              revoked_at = now(),
              updated_at = now()
        WHERE workspace_id = $1 AND id = $2
        RETURNING ${CONNECTION_COLUMNS}`,
      [tenant.workspaceId, connectionId],
    );
    return result.rows[0] ?? null;
  });
  if (!saved) throw new BoxOAuthError("BOX_NOT_FOUND", "The Box connection was removed.");
  return toConnectionDto(saved, []);
}

export interface StagingBoxEvidenceDto {
  id: string;
  fileId: string;
  versionId: string;
  name: string;
  status: string;
  indexedAt: string | null;
  itemCount: number;
  preview: string[];
}

export async function listStagingBoxEvidence(
  pool: Pool,
  tenant: PostgresTenantContext,
  connectionId: string,
): Promise<StagingBoxEvidenceDto[]> {
  if (boxStagingRestrictedForWorkspace(tenant.workspaceId)) {
    throw new BoxOAuthError(
      "BOX_RESTRICTED",
      BOX_SHARED_CONNECTOR_RESTRICTED_MESSAGE,
    );
  }
  return withPostgresTransaction(pool, tenant, async (client) => {
    const connection = await loadConnection(client, tenant.workspaceId, connectionId);
    if (!connection) {
      throw new BoxOAuthError("BOX_NOT_FOUND", "That Box connection is not available.");
    }
    const result = await client.query<{
      id: string;
      box_file_id: string;
      box_version: string;
      name: string;
      status: string;
      indexed_at: Date | null;
      item_count: string;
      preview: unknown;
    }>(
      `SELECT ef.id, ef.box_file_id, ef.box_version, ef.name, ef.status,
              ef.indexed_at,
              count(ei.id)::text AS item_count,
              coalesce(
                jsonb_agg(left(ei.text, 240) ORDER BY ei.id)
                  FILTER (WHERE ei.id IS NOT NULL),
                '[]'::jsonb
              ) AS preview
         FROM evidence_files ef
         LEFT JOIN evidence_items ei
           ON ei.workspace_id = ef.workspace_id
          AND ei.evidence_file_id = ef.id
          AND ei.status = 'active'
        WHERE ef.workspace_id = $1 AND ef.box_connection_id = $2
        GROUP BY ef.id, ef.box_file_id, ef.box_version, ef.name, ef.status, ef.indexed_at
        ORDER BY ef.last_seen_at DESC`,
      [tenant.workspaceId, connectionId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      fileId: row.box_file_id,
      versionId: row.box_version,
      name: row.name,
      status: row.status,
      indexedAt: row.indexed_at?.toISOString() ?? null,
      itemCount: Number(row.item_count),
      preview: stringArray(row.preview),
    }));
  });
}

export async function markBoxConnectionReauthorization(
  pool: Pool,
  tenant: PostgresTenantContext,
  connectionId: string,
): Promise<void> {
  await withPostgresTransaction(pool, tenant, async (client) => {
    await client.query(
      `UPDATE box_connections
          SET status = 'reauth_required', updated_at = now()
        WHERE workspace_id = $1 AND id = $2 AND status = 'connected'`,
      [tenant.workspaceId, connectionId],
    );
  });
}

/**
 * Re-encrypt one workspace's tokens under the active key. Old keys must stay
 * in BOX_TOKEN_ENCRYPTION_KEYS until this job reports zero failures.
 */
export async function rotateStagingBoxTokenKeys(
  pool: Pool,
  tenant: PostgresTenantContext,
): Promise<{ rotated: number }> {
  const keyring = getBoxTokenKeyring();
  return withPostgresTransaction(pool, tenant, async (client) => {
    const result = await client.query<ConnectionRow>(
      `SELECT ${CONNECTION_COLUMNS}
         FROM box_connections
        WHERE workspace_id = $1
          AND status = 'connected'
          AND token_key_id <> $2
          AND token_key_id <> 'connector'`,
      [tenant.workspaceId, keyring.activeKeyId],
    );
    for (const connection of result.rows) {
      const tokens = connectionTokens(connection);
      const access = rotateIntegrationSecret(
        {
          ciphertext: connection.encrypted_access_token,
          keyId: connection.token_key_id,
        },
        accessContext(connection.workspace_id, connection.provider_subject),
      );
      const refresh = tokens.refreshToken
        ? rotateIntegrationSecret(
            {
              ciphertext: connection.encrypted_refresh_token!,
              keyId: connection.token_key_id,
            },
            refreshContext(connection.workspace_id, connection.provider_subject),
          )
        : null;
      await client.query(
        `UPDATE box_connections
            SET encrypted_access_token = $1,
                encrypted_refresh_token = $2,
                token_key_id = $3,
                updated_at = now()
          WHERE workspace_id = $4 AND id = $5`,
        [
          access.ciphertext,
          refresh?.ciphertext ?? null,
          access.keyId,
          tenant.workspaceId,
          connection.id,
        ],
      );
    }
    return { rotated: result.rows.length };
  });
}
