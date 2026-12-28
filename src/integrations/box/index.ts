export interface BoxWorkspaceConsent {
  rootFolderId: string;
  allowedFolderIds: string[];
  selectedFileIds: string[];
  consentAt: string;
  autoSaveEnabled: boolean;
}

export function isFolderAllowed(allowedFolderIds: string[], folderId: string): boolean {
  return allowedFolderIds.includes(folderId);
}

export function isAncestorAllowed(allowedFolderIds: string[], folderId: string, parentId?: string): boolean {
  if (allowedFolderIds.includes(folderId)) return true;
  if (parentId && allowedFolderIds.includes(parentId)) return true;
  return false;
}

export function validateFileInAllowedFolder(allowedFolderIds: string[], folderId: string): void {
  if (!isFolderAllowed(allowedFolderIds, folderId)) {
    throw new Error("File outside approved folder");
  }
}
