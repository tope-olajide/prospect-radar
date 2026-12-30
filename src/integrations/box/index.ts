import crypto from "node:crypto";
import { z } from "zod";
import {
  discoverConnector,
  isSafeGatewayUrl,
  isTrustedPath,
  validateOperation,
  type DiscoveredConnector,
} from "@/integrations/gateway";

export interface BoxWorkspaceConsent {
  rootFolderId: string;
  allowedFolderIds: string[];
  selectedFileIds: string[];
  consentAt: string;
  autoSaveEnabled: boolean;
}

export type BoxConnectionState =
  | "connected"
  | "setup"
  | "restricted"
  | "reauthorization"
  | "unavailable";

export type BoxErrorCode =
  | "BOX_REAUTH"
  | "BOX_RESTRICTED"
  | "BOX_NOT_FOUND"
  | "BOX_INVALID_RESPONSE"
  | "BOX_RETRYABLE"
  | "BOX_TOO_LARGE"
  | "BOX_UNSAFE_PATH";

export class BoxGatewayError extends Error {
  readonly reference: string;
  constructor(
    readonly code: BoxErrorCode,
    message: string,
    readonly retryable = false,
    reference: string = crypto.randomUUID(),
  ) {
    super(message);
    this.name = "BoxGatewayError";
    this.reference = reference;
  }
}

const boxIdSchema = z.string().trim().min(1).max(128);

export const boxFolderSchema = z.object({
  id: boxIdSchema,
  type: z.literal("folder"),
  name: z.string().min(1),
  parent: z.object({ id: boxIdSchema, type: z.literal("folder").optional() }).optional(),
});

export const boxFileVersionSchema = z.object({
  id: boxIdSchema,
  type: z.literal("file_version").optional(),
  size: z.number().nonnegative().optional(),
  modified_at: z.string().optional(),
});

export const boxFileSchema = z.object({
  id: boxIdSchema,
  type: z.literal("file"),
  name: z.string().min(1),
  size: z.number().nonnegative().optional(),
  mime_type: z.string().optional(),
  extension: z.string().optional(),
  sha1: z.string().optional(),
  content_modified_at: z.string().optional(),
  file_version: boxFileVersionSchema.optional(),
  parent: z.object({ id: boxIdSchema, type: z.literal("folder").optional() }).optional(),
});

export interface BoxFolder {
  id: string;
  name: string;
  parentId: string | null;
}

export interface BoxFile {
  id: string;
  name: string;
  size: number;
  mime: string;
  versionId: string;
  sha1: string | null;
  parentId: string | null;
  modifiedAt: string | null;
}

export interface BoxFolderItem {
  type: "folder" | "file";
  id: string;
  name: string;
  parentId: string | null;
  size: number | null;
  mime: string | null;
  versionId: string | null;
}

export interface BoxFolderListing {
  folder: BoxFolder;
  breadcrumbs: BoxFolder[];
  items: BoxFolderItem[];
}

export interface BoxFileVersion {
  id: string;
  size: number | null;
  modifiedAt: string | null;
}

const folderItemsSchema = z.object({
  entries: z.array(z.unknown()),
});

const folderVersionsSchema = z.object({
  entries: z.array(boxFileVersionSchema),
});

export function parseBoxFolder(raw: unknown): BoxFolder {
  const parsed = boxFolderSchema.safeParse(raw);
  if (!parsed.success) {
    throw new BoxGatewayError("BOX_INVALID_RESPONSE", "Box returned invalid folder metadata.");
  }
  return {
    id: parsed.data.id,
    name: parsed.data.name,
    parentId: parsed.data.parent?.id ?? null,
  };
}

export function parseBoxFile(raw: unknown): BoxFile {
  const parsed = boxFileSchema.safeParse(raw);
  if (!parsed.success || !parsed.data.file_version?.id) {
    throw new BoxGatewayError("BOX_INVALID_RESPONSE", "Box returned invalid file metadata.");
  }
  return {
    id: parsed.data.id,
    name: parsed.data.name,
    size: parsed.data.size ?? parsed.data.file_version.size ?? 0,
    mime: parsed.data.mime_type ?? "application/octet-stream",
    versionId: parsed.data.file_version.id,
    sha1: parsed.data.sha1 ?? null,
    parentId: parsed.data.parent?.id ?? null,
    modifiedAt: parsed.data.file_version.modified_at ?? parsed.data.content_modified_at ?? null,
  };
}

export function boxFileUrl(fileId: string): string {
  return `https://app.box.com/file/${encodeURIComponent(fileId)}`;
}

export interface BoxClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxMetadataBytes?: number;
  maxDownloadBytes?: number;
  connector?: DiscoveredConnector;
}

function safeOperation(connector: DiscoveredConnector | undefined, operation: string): void {
  if (connector && !validateOperation(connector, operation)) {
    throw new BoxGatewayError("BOX_RESTRICTED", `Box operation "${operation}" is not approved.`);
  }
}

function ensureBoxId(value: string): string {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
    throw new BoxGatewayError("BOX_UNSAFE_PATH", "The Box identifier is not valid.");
  }
  return value;
}

function boxErrorForStatus(status: number, reference: string): BoxGatewayError {
  if (status === 401) {
    return new BoxGatewayError(
      "BOX_REAUTH",
      "Box access has expired. Reconnect Box and try again.",
      false,
      reference,
    );
  }
  if (status === 403) {
    return new BoxGatewayError(
      "BOX_RESTRICTED",
      "Box denied this operation for the connected account.",
      false,
      reference,
    );
  }
  if (status === 404 || status === 410) {
    return new BoxGatewayError(
      "BOX_NOT_FOUND",
      "That Box item is not available.",
      false,
      reference,
    );
  }
  if (status === 408 || status === 429 || status >= 500) {
    return new BoxGatewayError(
      "BOX_RETRYABLE",
      "Box is temporarily unavailable. Try again shortly.",
      true,
      reference,
    );
  }
  return new BoxGatewayError(
    "BOX_RESTRICTED",
    "Box rejected this request.",
    false,
    reference,
  );
}

async function readBounded(response: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new BoxGatewayError("BOX_TOO_LARGE", "The Box response exceeded the allowed size.");
  }
  const reader = response.body?.getReader();
  if (!reader) {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) {
      throw new BoxGatewayError("BOX_TOO_LARGE", "The Box response exceeded the allowed size.");
    }
    return bytes;
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new BoxGatewayError("BOX_TOO_LARGE", "The Box response exceeded the allowed size.");
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

export class BoxClient {
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxMetadataBytes: number;
  private readonly maxDownloadBytes: number;
  private readonly connector?: DiscoveredConnector;

  constructor(options: BoxClientOptions) {
    if (!isSafeGatewayUrl(options.baseUrl)) {
      throw new BoxGatewayError("BOX_UNSAFE_PATH", "The Box connector gateway URL is not valid.");
    }
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.maxMetadataBytes = options.maxMetadataBytes ?? 2 * 1024 * 1024;
    this.maxDownloadBytes = options.maxDownloadBytes ?? 10 * 1024 * 1024;
    this.connector = options.connector;
  }

  private urlFor(path: string, query?: Record<string, string>): URL {
    if (!isTrustedPath(path)) {
      throw new BoxGatewayError("BOX_UNSAFE_PATH", "The Box request path is not valid.");
    }
    const url = new URL(`${this.baseUrl}${path}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        url.searchParams.set(key, value);
      }
    }
    return url;
  }

  private async request(path: string, init: RequestInit, maxBytes: number): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(this.urlFor(path).toString(), {
        ...init,
        signal: controller.signal,
        redirect: "error",
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw boxErrorForStatus(response.status, crypto.randomUUID());
      }
      return response;
    } catch (error) {
      if (error instanceof BoxGatewayError) throw error;
      if (error instanceof Error && error.name === "AbortError") {
        throw new BoxGatewayError("BOX_RETRYABLE", "Box did not respond in time.", true);
      }
      throw new BoxGatewayError("BOX_RETRYABLE", "Box could not be reached.", true);
    } finally {
      clearTimeout(timeout);
    }
  }

  private async requestJson(path: string, init: RequestInit = {}): Promise<unknown> {
    const response = await this.request(path, init, this.maxMetadataBytes);
    const bytes = await readBounded(response, this.maxMetadataBytes);
    try {
      return JSON.parse(bytes.toString("utf8")) as unknown;
    } catch {
      throw new BoxGatewayError("BOX_INVALID_RESPONSE", "Box returned unreadable metadata.");
    }
  }

  async getFolder(folderId: string, operation = "list"): Promise<BoxFolder> {
    safeOperation(this.connector, operation);
    const data = await this.requestJson(`/2.0/folders/${ensureBoxId(folderId)}?fields=id,name,parent`);
    return parseBoxFolder(data);
  }

  async listFolder(folderId: string): Promise<BoxFolderItem[]> {
    safeOperation(this.connector, "list");
    const data = await this.requestJson(
      `/2.0/folders/${ensureBoxId(folderId)}/items?fields=id,type,name,size,mime_type,file_version,parent&limit=200`,
    );
    const parsed = folderItemsSchema.safeParse(data);
    if (!parsed.success) {
      throw new BoxGatewayError("BOX_INVALID_RESPONSE", "Box returned invalid folder contents.");
    }
    const items: BoxFolderItem[] = [];
    for (const raw of parsed.data.entries) {
      const candidate =
        raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
      if (!candidate) {
        throw new BoxGatewayError("BOX_INVALID_RESPONSE", "Box returned an invalid folder item.");
      }
      if (candidate.type === "folder") {
        const folder = parseBoxFolder(candidate);
        items.push({
          type: "folder",
          id: folder.id,
          name: folder.name,
          parentId: folder.parentId,
          size: null,
          mime: null,
          versionId: null,
        });
        continue;
      }
      if (candidate.type === "file") {
        const file = parseBoxFile(candidate);
        items.push({
          type: "file",
          id: file.id,
          name: file.name,
          parentId: file.parentId,
          size: file.size,
          mime: file.mime,
          versionId: file.versionId,
        });
        continue;
      }
      throw new BoxGatewayError("BOX_INVALID_RESPONSE", "Box returned an unsupported folder item.");
    }
    return items;
  }

  async getFile(fileId: string): Promise<BoxFile> {
    safeOperation(this.connector, "read");
    const data = await this.requestJson(
      `/2.0/files/${ensureBoxId(fileId)}?fields=id,name,size,mime_type,extension,sha1,content_modified_at,parent,file_version`,
    );
    return parseBoxFile(data);
  }

  async getFileVersions(fileId: string): Promise<BoxFileVersion[]> {
    safeOperation(this.connector, "retrieve");
    const data = await this.requestJson(
      `/2.0/files/${ensureBoxId(fileId)}/versions?fields=id,type,size,modified_at`,
    );
    const parsed = folderVersionsSchema.safeParse(data);
    if (!parsed.success) {
      throw new BoxGatewayError("BOX_INVALID_RESPONSE", "Box returned invalid version metadata.");
    }
    return parsed.data.entries.map((version) => ({
      id: version.id,
      size: version.size ?? null,
      modifiedAt: version.modified_at ?? null,
    }));
  }

  async downloadFile(fileId: string, versionId?: string): Promise<{ bytes: Buffer; contentType: string }> {
    safeOperation(this.connector, "download");
    const query = versionId ? `?version=${encodeURIComponent(ensureBoxId(versionId))}` : "";
    const response = await this.request(
      `/2.0/files/${ensureBoxId(fileId)}/content${query}`,
      { method: "GET" },
      this.maxDownloadBytes,
    );
    const bytes = await readBounded(response, this.maxDownloadBytes);
    return {
      bytes,
      contentType: response.headers.get("content-type") ?? "application/octet-stream",
    };
  }

  async createFolder(parentId: string, name: string): Promise<BoxFolder> {
    safeOperation(this.connector, "create");
    const data = await this.requestJson("/2.0/folders?fields=id,name,parent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, parent: { id: ensureBoxId(parentId) } }),
    });
    return parseBoxFolder(data);
  }

  async uploadFile(input: {
    parentId: string;
    name: string;
    bytes: Buffer | Uint8Array;
    contentType: string;
  }): Promise<BoxFile> {
    safeOperation(this.connector, "upload");
    const form = new FormData();
    form.append(
      "attributes",
      JSON.stringify({ name: input.name, parent: { id: ensureBoxId(input.parentId) } }),
    );
    form.append(
      "file",
      new Blob([new Uint8Array(input.bytes)], { type: input.contentType }),
      input.name,
    );
    const response = await this.request(
      "/2.0/files/content?fields=id,name,size,mime_type,extension,sha1,content_modified_at,parent,file_version",
      { method: "POST", body: form },
      this.maxMetadataBytes,
    );
    const bytes = await readBounded(response, this.maxMetadataBytes);
    let data: unknown;
    try {
      data = JSON.parse(bytes.toString("utf8"));
    } catch {
      throw new BoxGatewayError("BOX_INVALID_RESPONSE", "Box returned unreadable file metadata.");
    }
    const entries =
      data && typeof data === "object" && Array.isArray((data as { entries?: unknown }).entries)
        ? ((data as { entries: unknown[] }).entries)
        : [];
    if (entries.length !== 1) {
      throw new BoxGatewayError("BOX_INVALID_RESPONSE", "Box did not confirm exactly one saved file.");
    }
    return parseBoxFile(entries[0]);
  }
}

export interface BoxRouteResolution {
  state: BoxConnectionState;
  client: BoxClient | null;
  message: string;
  reconnectUrl?: string;
  setupUrl?: string;
}

export async function resolveBoxRoute(
  options: {
    discover?: typeof discoverConnector;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    maxDownloadBytes?: number;
  } = {},
): Promise<BoxRouteResolution> {
  const discovered = await (options.discover ?? discoverConnector)("box");
  if (discovered.state === "connected") {
    if (!discovered.baseUrl || !isSafeGatewayUrl(discovered.baseUrl)) {
      return {
        state: "unavailable",
        client: null,
        message: "Box reported connected but did not provide a usable gateway route.",
      };
    }
    return {
      state: "connected",
      client: new BoxClient({
        baseUrl: discovered.baseUrl,
        connector: discovered,
        fetchImpl: options.fetchImpl,
        timeoutMs: options.timeoutMs,
        maxDownloadBytes: options.maxDownloadBytes,
      }),
      message: "Box is connected through the organization gateway.",
    };
  }
  if (discovered.state === "restricted") {
    return {
      state: "restricted",
      client: null,
      message: "This Sprite is not permitted to use the connected Box account.",
      reconnectUrl: discovered.manageUrl,
    };
  }
  if (discovered.state === "setup") {
    return {
      state: "setup",
      client: null,
      message: "Box is not connected for this organization yet.",
      setupUrl: discovered.setupUrl,
    };
  }
  return {
    state: "unavailable",
    client: null,
    message: "The Box connector is not available.",
  };
}

export function folderIsInAncestry(
  folderId: string,
  rootFolderId: string,
  parentById: Map<string, string | null>,
  maxDepth = 30,
): boolean {
  if (folderId === rootFolderId) return true;
  const seen = new Set<string>();
  let current: string | null | undefined = folderId;
  let depth = 0;
  while (current) {
    if (seen.has(current)) return false;
    seen.add(current);
    if (current === rootFolderId) return true;
    if (depth >= maxDepth) return false;
    current = parentById.get(current) ?? null;
    depth += 1;
  }
  return false;
}

export function isFolderAllowed(allowedFolderIds: string[], folderId: string): boolean {
  return allowedFolderIds.includes(folderId);
}

export function isAncestorAllowed(
  allowedFolderIds: string[],
  folderId: string,
  parentId?: string,
): boolean {
  return isFolderAllowed(allowedFolderIds, folderId) || Boolean(parentId && allowedFolderIds.includes(parentId));
}

export function validateFileInAllowedFolder(allowedFolderIds: string[], folderId: string): void {
  if (!isFolderAllowed(allowedFolderIds, folderId)) {
    throw new BoxGatewayError("BOX_RESTRICTED", "File outside approved folder");
  }
}
