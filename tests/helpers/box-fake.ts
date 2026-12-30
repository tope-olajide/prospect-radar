import type { BoxClient, BoxFile, BoxFolder } from "@/integrations/box";

export interface FakeBoxOptions {
  file: BoxFile;
  bytes: Buffer | string;
  versions?: string[];
  folders?: Record<string, BoxFolder>;
  failDownloads?: number;
}

export function fakeBoxClient(options: FakeBoxOptions): BoxClient {
  const folders: Record<string, BoxFolder> = options.folders ?? {
    root: { id: "root", name: "Approved", parentId: null },
    child: { id: "child", name: "Child", parentId: "root" },
  };
  const bytes = Buffer.isBuffer(options.bytes) ? options.bytes : Buffer.from(options.bytes);
  let downloads = 0;
  const client = {
    async getFolder(folderId: string): Promise<BoxFolder> {
      const folder = folders[folderId];
      if (!folder) throw new Error("missing fake folder");
      return folder;
    },
    async getFile(): Promise<BoxFile> {
      return options.file;
    },
    async getFileVersions() {
      return (options.versions ?? [options.file.versionId]).map((id) => ({
        id,
        size: options.file.size,
        modifiedAt: null,
      }));
    },
    async downloadFile() {
      downloads += 1;
      if (options.failDownloads && downloads <= options.failDownloads) {
        throw new Error("Transient fake download error");
      }
      return { bytes, contentType: options.file.mime };
    },
    async listFolder() {
      return [];
    },
    async createFolder() {
      throw new Error("The fake Box client cannot create folders.");
    },
  };
  return client as unknown as BoxClient;
}
