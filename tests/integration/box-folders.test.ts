import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { persistConsent } from "@/modules/box";
import { BoxClient, parseBoxFolder } from "@/integrations/box";
import { listApprovedFolder } from "@/modules/box";

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    headers: { "content-type": "application/json" },
  });
}

describe("box folders", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-boxf-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
    sqlite
      .prepare("INSERT OR IGNORE INTO workspaces (id,name,created_at) VALUES (?,?,?)")
      .run("w1", "W", new Date().toISOString());
    persistConsent(sqlite, {
      workspaceId: "w1",
      rootFolderId: "root",
      allowedFolderIds: ["root", "child"],
      selectedFileIds: [],
      autoSaveEnabled: false,
    });
  });
  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("uploads through the Sprite gateway's documented upload endpoint", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      expect(new URL(String(input)).pathname).toBe(
        "/box/connection/upload/files/content",
      );
      return json({
        entries: [
          {
            id: "file1",
            type: "file",
            name: "draft.md",
            size: 1,
            file_version: { id: "v1", type: "file_version" },
          },
        ],
      });
    });
    const client = new BoxClient({
      baseUrl: "https://gateway.test/box/connection",
      fetchImpl: fetchImpl as typeof fetch,
    });
    const file = await client.uploadFile({
      parentId: "0",
      name: "draft.md",
      bytes: Buffer.from("x"),
      contentType: "text/markdown",
    });
    expect(file.versionId).toBe("v1");
  });

  it("accepts the root folder's null parent from Box", () => {
    expect(
      parseBoxFolder({ id: "0", type: "folder", name: "All Files", parent: null }),
    ).toEqual({ id: "0", name: "All Files", parentId: null });
  });

  it("I04.3 - lists a folder only through its currently verified path", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/folders/child")) {
        return json({ id: "child", type: "folder", name: "Child", parent: { id: "root" } });
      }
      if (url.pathname.endsWith("/folders/root")) {
        return json({ id: "root", type: "folder", name: "Root" });
      }
      if (url.pathname.endsWith("/folders/child/items")) {
        return json({
          entries: [
            {
              id: "file1",
              type: "file",
              name: "brief.pdf",
              size: 5,
              parent: { id: "child" },
              file_version: { id: "v1", type: "file_version" },
            },
            {
              id: "folder2",
              type: "folder",
              name: "Nested",
              parent: { id: "child" },
            },
          ],
        });
      }
      return json({ error: "not found" });
    });
    const client = new BoxClient({
      baseUrl: "https://gateway.test/box/connection",
      fetchImpl: fetchImpl as typeof fetch,
    });
    const consent = {
      rootFolderId: "root",
      allowedFolderIds: ["root", "child"],
      selectedFileIds: [],
      consentAt: new Date().toISOString(),
      autoSaveEnabled: false,
      connectionState: "connected" as const,
      lastCheckedAt: null,
      lastErrorCode: null,
      ocrConsent: false,
    };
    const result = await listApprovedFolder(client, consent, "child");
    expect(result.breadcrumbs.map((folder) => folder.id)).toEqual(["root", "child"]);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({ type: "file", versionId: "v1" });
  });
});
