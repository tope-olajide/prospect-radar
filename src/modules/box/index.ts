import type Database from "better-sqlite3";
import {
  BoxGatewayError,
  BoxClient,
  type BoxConnectionState,
  type BoxFile,
  type BoxFolder,
  type BoxFolderItem,
  type BoxWorkspaceConsent,
} from "@/integrations/box";

export interface BoxConsentInput {
  workspaceId: string;
  rootFolderId: string;
  allowedFolderIds: string[];
  selectedFileIds: string[];
  autoSaveEnabled: boolean;
  ocrConsent?: boolean;
  connectionState?: BoxConnectionState;
}

export interface BoxConsent extends BoxWorkspaceConsent {
  connectionState: BoxConnectionState;
  lastCheckedAt: string | null;
  lastErrorCode: string | null;
  ocrConsent: boolean;
}

interface ConsentRow {
  root_folder_id: string;
  allowed_folder_ids_json: string;
  selected_file_ids_json: string;
  consent_at: string;
  auto_save_enabled: number;
  connection_state: BoxConnectionState;
  last_checked_at: string | null;
  last_error_code: string | null;
  ocr_consent: number;
}

function parseStringList(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function toConsent(row: ConsentRow): BoxConsent {
  return {
    rootFolderId: row.root_folder_id,
    allowedFolderIds: parseStringList(row.allowed_folder_ids_json),
    selectedFileIds: parseStringList(row.selected_file_ids_json),
    consentAt: row.consent_at,
    autoSaveEnabled: row.auto_save_enabled === 1,
    connectionState: row.connection_state,
    lastCheckedAt: row.last_checked_at,
    lastErrorCode: row.last_error_code,
    ocrConsent: row.ocr_consent === 1,
  };
}

export function persistConsent(sqlite: Database.Database, input: BoxConsentInput): void {
  const allowed = [...new Set([input.rootFolderId, ...input.allowedFolderIds])];
  const selected = [...new Set(input.selectedFileIds)];
  sqlite
    .prepare(
      `INSERT INTO box_workspaces
         (id, workspace_id, root_folder_id, allowed_folder_ids_json, selected_file_ids_json, consent_at,
          auto_save_enabled, connection_state, last_checked_at, last_error_code, ocr_consent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
       ON CONFLICT(workspace_id) DO UPDATE SET
         root_folder_id = excluded.root_folder_id,
         allowed_folder_ids_json = excluded.allowed_folder_ids_json,
         selected_file_ids_json = excluded.selected_file_ids_json,
         consent_at = excluded.consent_at,
         auto_save_enabled = excluded.auto_save_enabled,
         connection_state = excluded.connection_state,
         last_checked_at = excluded.last_checked_at,
         last_error_code = NULL,
         ocr_consent = excluded.ocr_consent`,
    )
    .run(
      input.workspaceId,
      input.workspaceId,
      input.rootFolderId,
      JSON.stringify(allowed),
      JSON.stringify(selected),
      new Date().toISOString(),
      input.autoSaveEnabled ? 1 : 0,
      input.connectionState ?? "connected",
      new Date().toISOString(),
      input.ocrConsent ? 1 : 0,
    );
}

export function getConsent(sqlite: Database.Database, workspaceId: string): BoxConsent | null {
  const row = sqlite
    .prepare("SELECT * FROM box_workspaces WHERE workspace_id = ?")
    .get(workspaceId) as ConsentRow | undefined;
  return row ? toConsent(row) : null;
}

export function updateSelectedFileIds(
  sqlite: Database.Database,
  workspaceId: string,
  fileIds: string[],
): BoxConsent | null {
  const cleanIds = [...new Set(fileIds.filter((id) => /^[A-Za-z0-9_-]{1,128}$/.test(id)))];
  const result = sqlite
    .prepare(
      `UPDATE box_workspaces SET selected_file_ids_json = ?, connection_state = 'connected',
       last_error_code = NULL, last_checked_at = ? WHERE workspace_id = ?`,
    )
    .run(JSON.stringify(cleanIds), new Date().toISOString(), workspaceId);
  return result.changes > 0 ? getConsent(sqlite, workspaceId) : null;
}

export function updateOcrConsent(
  sqlite: Database.Database,
  workspaceId: string,
  consent: boolean,
): BoxConsent | null {
  sqlite
    .prepare("UPDATE box_workspaces SET ocr_consent = ? WHERE workspace_id = ?")
    .run(consent ? 1 : 0, workspaceId);
  return getConsent(sqlite, workspaceId);
}

export function updateAutoSave(
  sqlite: Database.Database,
  workspaceId: string,
  enabled: boolean,
): BoxConsent | null {
  sqlite
    .prepare("UPDATE box_workspaces SET auto_save_enabled = ? WHERE workspace_id = ?")
    .run(enabled ? 1 : 0, workspaceId);
  return getConsent(sqlite, workspaceId);
}

export function recordBoxConnectionState(
  sqlite: Database.Database,
  workspaceId: string,
  state: BoxConnectionState,
  errorCode: string | null,
): void {
  sqlite
    .prepare(
      `UPDATE box_workspaces SET connection_state = ?, last_error_code = ?, last_checked_at = ? WHERE workspace_id = ?`,
    )
    .run(state, errorCode, new Date().toISOString(), workspaceId);
}

export function clearConsent(sqlite: Database.Database, workspaceId: string): void {
  sqlite.prepare("DELETE FROM box_workspaces WHERE workspace_id = ?").run(workspaceId);
}

export function assertFolderAllowed(
  sqlite: Database.Database,
  workspaceId: string,
  folderId: string,
): void {
  const consent = getConsent(sqlite, workspaceId);
  if (!consent) throw new BoxGatewayError("BOX_RESTRICTED", "Box access has not been approved.");
  if (!consent.allowedFolderIds.includes(folderId)) {
    throw new BoxGatewayError("BOX_RESTRICTED", "That folder is outside the approved Box scope.");
  }
}

/**
 * Walk the current parent chain to an explicit stop folder. This intentionally
 * fetches current metadata rather than trusting a path cached at setup time.
 */
export async function verifyFolderPath(
  client: BoxClient,
  folderId: string,
  stopFolderId: string,
  maxDepth = 30,
): Promise<BoxFolder[]> {
  const path: BoxFolder[] = [];
  const seen = new Set<string>();
  let cursor: string | null = folderId;
  let depth = 0;
  while (cursor) {
    if (seen.has(cursor)) {
      throw new BoxGatewayError("BOX_RESTRICTED", "Box returned a folder cycle.");
    }
    seen.add(cursor);
    if (depth > maxDepth) {
      throw new BoxGatewayError("BOX_RESTRICTED", "The Box folder is nested too deeply.");
    }
    let folder: BoxFolder;
    try {
      folder = await client.getFolder(cursor, cursor === folderId ? "read" : "list");
    } catch (error) {
      if (error instanceof BoxGatewayError && error.code === "BOX_NOT_FOUND") {
        throw new BoxGatewayError("BOX_NOT_FOUND", "The Box folder is no longer available.");
      }
      throw error;
    }
    path.push(folder);
    if (folder.id === stopFolderId) return path;
    cursor = folder.parentId;
    depth += 1;
  }
  throw new BoxGatewayError("BOX_RESTRICTED", "That folder is outside the approved Box scope.");
}

export async function listApprovedFolder(
  client: BoxClient,
  consent: BoxConsent,
  folderId: string,
): Promise<{ folder: BoxFolder; breadcrumbs: BoxFolder[]; items: BoxFolderItem[] }> {
  const path = await verifyFolderPath(client, folderId, consent.rootFolderId);
  return {
    folder: path[0],
    breadcrumbs: path.slice().reverse(),
    items: await client.listFolder(folderId),
  };
}

export async function assertFolderInAccount(
  client: BoxClient,
  folderId: string,
): Promise<BoxFolder> {
  if (folderId === "0") return client.getFolder("0", "list");
  const path = await verifyFolderPath(client, folderId, "0");
  return path[0];
}

export async function verifyFileInScope(
  client: BoxClient,
  consent: BoxConsent,
  fileId: string,
): Promise<BoxFile> {
  const file = await client.getFile(fileId);
  if (!file.parentId) {
    throw new BoxGatewayError("BOX_RESTRICTED", "Box did not return the file's current folder.");
  }
  await verifyFolderPath(client, file.parentId, consent.rootFolderId);
  return file;
}

export async function verifySelectedFile(
  client: BoxClient,
  consent: BoxConsent,
  fileId: string,
): Promise<BoxFile> {
  if (!consent.selectedFileIds.includes(fileId)) {
    throw new BoxGatewayError("BOX_RESTRICTED", "That file was not selected for this workspace.");
  }
  return verifyFileInScope(client, consent, fileId);
}

export async function ensureApprovedChildren(
  client: BoxClient,
  parentId: string,
  names: string[],
): Promise<BoxFolder[]> {
  const folders: BoxFolder[] = [];
  for (const name of names) {
    folders.push(await ensureChildFolder(client, parentId, name));
  }
  return folders;
}

/**
 * If a create request times out after Box accepted it, reconcile by listing
 * the children before retrying. This avoids creating duplicate folders.
 */
export async function ensureChildFolder(
  client: BoxClient,
  parentId: string,
  name: string,
): Promise<BoxFolder> {
  const find = async (): Promise<BoxFolder | null> => {
    const items = await client.listFolder(parentId);
    return (
      items.find(
        (item) => item.type === "folder" && item.name.toLowerCase() === name.toLowerCase(),
      ) as BoxFolder | null
    );
  };
  let existing = await find();
  if (existing) return existing;
  try {
    return await client.createFolder(parentId, name);
  } catch (error) {
    if (error instanceof BoxGatewayError && error.retryable) {
      existing = await find();
      if (existing) return existing;
    }
    throw error;
  }
}
