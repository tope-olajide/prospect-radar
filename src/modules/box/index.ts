import type Database from "better-sqlite3";
import { validateFileInAllowedFolder } from "@/integrations/box";

export interface BoxConsentInput {
  workspaceId: string;
  rootFolderId: string;
  allowedFolderIds: string[];
  selectedFileIds: string[];
  autoSaveEnabled: boolean;
}

export function persistConsent(sqlite: Database.Database, input: BoxConsentInput): void {
  sqlite
    .prepare(
      `INSERT INTO box_workspaces (id, workspace_id, root_folder_id, allowed_folder_ids_json, selected_file_ids_json, consent_at, auto_save_enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id) DO UPDATE SET root_folder_id=excluded.root_folder_id,
         allowed_folder_ids_json=excluded.allowed_folder_ids_json,
         selected_file_ids_json=excluded.selected_file_ids_json,
         consent_at=excluded.consent_at,
         auto_save_enabled=excluded.auto_save_enabled`,
    )
    .run(
      input.workspaceId,
      input.workspaceId,
      input.rootFolderId,
      JSON.stringify(input.allowedFolderIds),
      JSON.stringify(input.selectedFileIds),
      new Date().toISOString(),
      input.autoSaveEnabled ? 1 : 0,
    );
}

export function getConsent(sqlite: Database.Database, workspaceId: string) {
  const row = sqlite.prepare("SELECT * FROM box_workspaces WHERE workspace_id = ?").get(workspaceId) as any;
  if (!row) return null;
  return {
    rootFolderId: row.root_folder_id,
    allowedFolderIds: JSON.parse(row.allowed_folder_ids_json),
    selectedFileIds: JSON.parse(row.selected_file_ids_json),
    consentAt: row.consent_at,
    autoSaveEnabled: row.auto_save_enabled === 1,
  };
}

export function assertFolderAllowed(sqlite: Database.Database, workspaceId: string, folderId: string): void {
  const consent = getConsent(sqlite, workspaceId);
  if (!consent) throw new Error("No consent");
  validateFileInAllowedFolder(consent.allowedFolderIds, folderId);
}

export function createApprovedFolders(
  sqlite: Database.Database,
  workspaceId: string,
  folders: string[],
): string[] {
  const consent = getConsent(sqlite, workspaceId);
  if (!consent) throw new Error("No consent");
  const created: string[] = [];
  for (const folder of folders) {
    if (!consent.allowedFolderIds.includes(folder)) {
      throw new Error("Folder not approved");
    }
    created.push(folder);
  }
  return created;
}
