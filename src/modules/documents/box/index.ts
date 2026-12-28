export interface BoxUploadResult { fileId: string; version: string; }

export function uploadToBox(fileName: string, content: string, allowed: boolean): BoxUploadResult {
  if (!allowed) throw new Error("Not allowed");
  return { fileId: `box-${fileName}`, version: "v1" };
}
