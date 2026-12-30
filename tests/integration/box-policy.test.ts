import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, closeDatabase } from "@/db/client";
import { persistConsent, getConsent, assertFolderAllowed } from "@/modules/box";
import { BoxClient, folderIsInAncestry } from "@/integrations/box";
import { verifyFolderPath, verifySelectedFile, ensureChildFolder } from "@/modules/box";

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function connector(operations = ["list", "read", "create", "download", "retrieve"]): any {
  return {
    name: "box",
    state: "connected",
    baseUrl: "https://gateway.test/box/connection",
    allowedOperations: operations,
  };
}

function client(fetchImpl: typeof fetch, allowedOperations?: string[]): BoxClient {
  return new BoxClient({
    baseUrl: "https://gateway.test/box/connection",
    connector: connector(allowedOperations),
    fetchImpl,
  });
}

describe("box policy", () => {
  let sqlite: any;
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-box-"));
    sqlite = openDatabase(path.join(dir, "t.sqlite")).sqlite;
    sqlite.prepare("INSERT OR IGNORE INTO workspaces (id,name,created_at) VALUES (?,?,?)").run("w1", "W", new Date().toISOString());
  });
  afterEach(() => {
    closeDatabase(sqlite);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function consent() {
    persistConsent(sqlite, {
      workspaceId: "w1",
      rootFolderId: "root",
      allowedFolderIds: ["root", "child"],
      selectedFileIds: ["file1"],
      autoSaveEnabled: false,
    });
    const saved = getConsent(sqlite, "w1");
    if (!saved) throw new Error("consent was not saved");
    return saved;
  }

  it("I04.1 - persists the approved scope and explicit file selection", () => {
    const saved = consent();
    expect(saved.rootFolderId).toBe("root");
    expect(saved.allowedFolderIds).toEqual(["root", "child"]);
    expect(saved.selectedFileIds).toEqual(["file1"]);
  });

  it("I04.2 - rejects a folder outside the approved root", () => {
    consent();
    expect(() => assertFolderAllowed(sqlite, "w1", "f2")).toThrow("outside the approved Box scope");
    expect(() => assertFolderAllowed(sqlite, "w1", "child")).not.toThrow();
  });

  it("I04.3 - walks verified parents and rejects a moved file", async () => {
    let moved = false;
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/files/file1")) {
        return json({
          id: "file1",
          type: "file",
          name: "plan.pdf",
          size: 10,
          parent: { id: moved ? "moved" : "child" },
          file_version: { id: "v1", type: "file_version" },
        });
      }
      if (url.pathname.endsWith("/folders/child")) {
        return json({ id: "child", type: "folder", name: "Child", parent: { id: "root" } });
      }
      if (url.pathname.endsWith("/folders/root")) {
        return json({ id: "root", type: "folder", name: "Root" });
      }
      if (url.pathname.endsWith("/folders/moved")) {
        return json({ id: "moved", type: "folder", name: "Moved", parent: { id: "other-root" } });
      }
      if (url.pathname.endsWith("/folders/other-root")) {
        return json({ id: "other-root", type: "folder", name: "Other" });
      }
      return json({ error: "not found" }, 404);
    });
    const box = client(fetchImpl as typeof fetch);
    const saved = consent();
    await expect(verifySelectedFile(box, saved, "file1")).resolves.toMatchObject({
      id: "file1",
      versionId: "v1",
    });
    moved = true;
    await expect(verifySelectedFile(box, saved, "file1")).rejects.toMatchObject({
      code: "BOX_RESTRICTED",
    });
  });

  it("I04.4 - rejects cycles in a parent chain", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/folders/a")) {
        return json({ id: "a", type: "folder", name: "A", parent: { id: "b" } });
      }
      if (url.pathname.endsWith("/folders/b")) {
        return json({ id: "b", type: "folder", name: "B", parent: { id: "a" } });
      }
      return json({ id: "root", type: "folder", name: "Root" });
    });
    await expect(verifyFolderPath(client(fetchImpl as typeof fetch), "a", "root", 10)).rejects.toMatchObject({
      code: "BOX_RESTRICTED",
    });
  });

  it("I04.5 - does not download a file that was not explicitly selected", async () => {
    const fetchImpl = vi.fn();
    const box = client(fetchImpl as typeof fetch);
    await expect(verifySelectedFile(box, consent(), "other-file")).rejects.toMatchObject({
      code: "BOX_RESTRICTED",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("I04.6 - refuses an operation the connector policy does not allow", async () => {
    const fetchImpl = vi.fn();
    const box = client(fetchImpl as typeof fetch, ["list"]);
    await expect(box.downloadFile("file1")).rejects.toMatchObject({
      code: "BOX_RESTRICTED",
    });
    await expect(box.createFolder("root", "Drafts")).rejects.toMatchObject({
      code: "BOX_RESTRICTED",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("I04.7 - maps expired access to reconnect and malformed responses to a safe error", async () => {
    const expired = client(
      vi.fn(async () => json({ message: "expired" }, 401)) as unknown as typeof fetch,
    );
    await expect(expired.getFile("file1")).rejects.toMatchObject({
      code: "BOX_REAUTH",
    });
    const malformed = client(
      vi.fn(async () => json({ id: "file1", type: "file", name: "bad.pdf" })) as unknown as typeof fetch,
    );
    await expect(malformed.getFile("file1")).rejects.toMatchObject({
      code: "BOX_INVALID_RESPONSE",
    });
  });

  it("I04.8 - reconciles a timed-out folder creation before repeating it", async () => {
    let created = false;
    let createCalls = 0;
    const folders: any[] = [];
    const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/folders/root/items")) {
        return json({ entries: folders });
      }
      if (url.pathname.endsWith("/folders") && init?.method === "POST") {
        createCalls += 1;
        const body = JSON.parse(String(init.body));
        const folder = { id: "new-folder", type: "folder", name: body.name, parent: { id: "root" } };
        folders.push(folder);
        created = true;
        return json({ message: "timeout" }, 504);
      }
      return json({ error: "not found" }, 404);
    });
    const result = await ensureChildFolder(client(fetchImpl as typeof fetch), "root", "Drafts");
    expect(created).toBe(true);
    expect(createCalls).toBe(1);
    expect(result.id).toBe("new-folder");
  });

  it("I04.9 - maps parent chains with cycle protection", () => {
    expect(folderIsInAncestry("child", "root", new Map([["child", "root"]]))).toBe(true);
    expect(folderIsInAncestry("child", "root", new Map([["child", "other"]]))).toBe(false);
    expect(folderIsInAncestry("a", "root", new Map([["a", "b"], ["b", "a"]]))).toBe(false);
  });
});
