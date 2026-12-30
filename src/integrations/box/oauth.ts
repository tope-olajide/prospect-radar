import crypto from "node:crypto";

export type BoxOAuthErrorCode =
  | "BOX_OAUTH_UNAVAILABLE"
  | "BOX_OAUTH_DENIED"
  | "BOX_OAUTH_INVALID_RESPONSE"
  | "BOX_REAUTH"
  | "BOX_RESTRICTED"
  | "BOX_NOT_FOUND"
  | "BOX_RETRYABLE"
  | "BOX_TOO_LARGE";

export class BoxOAuthError extends Error {
  readonly reference = crypto.randomUUID();

  constructor(
    readonly code: BoxOAuthErrorCode,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "BoxOAuthError";
  }
}

export interface BoxTokenSet {
  accessToken: string;
  refreshToken: string | null;
  expiresInSeconds: number;
  scopes: string[];
  tokenType: string;
}

export interface BoxAccount {
  id: string;
  email: string | null;
  name: string | null;
}

export interface BoxOAuthFolder {
  id: string;
  name: string;
  parentId: string | null;
}

export interface BoxOAuthFile {
  id: string;
  name: string;
  size: number;
  mime: string;
  versionId: string;
  parentId: string | null;
  modifiedAt: string | null;
}

export interface BoxFolderEntry {
  type: "folder" | "file";
  id: string;
  name: string;
  parentId: string | null;
  size: number | null;
  mime: string | null;
  versionId: string | null;
}

export interface BoxOAuthConfiguration {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string[];
  authorizedBaseUrl?: string;
}

export interface BoxAuthorizationRequest {
  state: string;
  codeChallenge: string;
}

export interface BoxCodeExchangeRequest {
  code: string;
  codeVerifier: string;
}

export interface BoxOAuthProvider {
  readonly scopes: string[];
  readonly redirectUri: string;
  authorizationUrl(request: BoxAuthorizationRequest): string;
  exchangeCode(request: BoxCodeExchangeRequest): Promise<BoxTokenSet>;
  getAccount(accessToken: string): Promise<BoxAccount>;
  getFolder(accessToken: string, folderId: string): Promise<BoxOAuthFolder>;
  listFolder(accessToken: string, folderId: string): Promise<BoxFolderEntry[]>;
  getFile(accessToken: string, fileId: string): Promise<BoxOAuthFile>;
  downloadFile(accessToken: string, fileId: string): Promise<Buffer>;
  revoke(token: string): Promise<void>;
}

const BOX_ID = /^[A-Za-z0-9_-]{1,128}$/;
const ALLOWED_SCOPES = new Set(["root_readonly", "item_download"]);
const MAX_DOWNLOAD_BYTES = 10 * 1024 * 1024;

function requireBoxId(value: string): string {
  if (!BOX_ID.test(value)) {
    throw new BoxOAuthError("BOX_NOT_FOUND", "That Box identifier is not valid.");
  }
  return value;
}

function normalizedScopes(raw: string | undefined): string[] {
  const scopes = (raw ?? "root_readonly")
    .split(/[\s,]+/)
    .map((scope) => scope.trim())
    .filter(Boolean);
  if (scopes.length === 0) return ["root_readonly"];
  if (!scopes.every((scope) => ALLOWED_SCOPES.has(scope))) {
    throw new BoxOAuthError(
      "BOX_RESTRICTED",
      "Only read-only Box scopes are permitted for evidence import.",
    );
  }
  return [...new Set(scopes)];
}

export function validateBoxRedirectUri(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new BoxOAuthError("BOX_OAUTH_UNAVAILABLE", "The Box callback URL is not valid.");
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new BoxOAuthError(
      "BOX_OAUTH_UNAVAILABLE",
      "The Box callback URL must use HTTPS outside localhost.",
    );
  }
  if (url.hash || url.username || url.password) {
    throw new BoxOAuthError("BOX_OAUTH_UNAVAILABLE", "The Box callback URL is not allowed.");
  }
  return url.toString();
}

export function boxOAuthConfigurationFromEnv(): BoxOAuthConfiguration | null {
  const clientId = process.env.BOX_CLIENT_ID?.trim();
  const clientSecret = process.env.BOX_CLIENT_SECRET?.trim();
  const redirectUri = process.env.BOX_OAUTH_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !redirectUri) return null;
  try {
    return {
      clientId,
      clientSecret,
      redirectUri: validateBoxRedirectUri(redirectUri),
      scopes: normalizedScopes(process.env.BOX_OAUTH_SCOPES),
    };
  } catch {
    return null;
  }
}

function boxErrorForStatus(status: number): BoxOAuthError {
  if (status === 401) {
    return new BoxOAuthError("BOX_REAUTH", "Box access has expired. Reconnect Box.");
  }
  if (status === 403) {
    return new BoxOAuthError("BOX_RESTRICTED", "Box denied access to that item.");
  }
  if (status === 404 || status === 410) {
    return new BoxOAuthError("BOX_NOT_FOUND", "That Box item is not available.");
  }
  if (status === 408 || status === 429 || status >= 500) {
    return new BoxOAuthError("BOX_RETRYABLE", "Box is temporarily unavailable.", true);
  }
  return new BoxOAuthError("BOX_RESTRICTED", "Box rejected that request.");
}

async function readBounded(response: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new BoxOAuthError("BOX_TOO_LARGE", "The Box file exceeds the 10 MB import limit.");
  }
  const reader = response.body?.getReader();
  if (!reader) {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) {
      throw new BoxOAuthError("BOX_TOO_LARGE", "The Box file exceeds the 10 MB import limit.");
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
      throw new BoxOAuthError("BOX_TOO_LARGE", "The Box file exceeds the 10 MB import limit.");
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

/** Real Box OAuth adapter. Live use requires operator-approved client credentials. */
export class HttpBoxOAuthProvider implements BoxOAuthProvider {
  readonly scopes: string[];
  readonly redirectUri: string;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly authorizationBase: string;
  private readonly apiBase: string;
  private readonly fetchImpl: typeof fetch;

  constructor(
    configuration: BoxOAuthConfiguration,
    options: { fetchImpl?: typeof fetch; authorizationBase?: string; apiBase?: string } = {},
  ) {
    this.clientId = configuration.clientId;
    this.clientSecret = configuration.clientSecret;
    this.redirectUri = validateBoxRedirectUri(configuration.redirectUri);
    this.scopes = configuration.scopes;
    this.authorizationBase =
      options.authorizationBase ??
      configuration.authorizedBaseUrl ??
      "https://account.box.com/api/oauth2/authorize";
    this.apiBase = (options.apiBase ?? "https://api.box.com").replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  authorizationUrl({ state, codeChallenge }: BoxAuthorizationRequest): string {
    const url = new URL(this.authorizationBase);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", this.clientId);
    url.searchParams.set("redirect_uri", this.redirectUri);
    url.searchParams.set("scope", this.scopes.join(" "));
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    return url.toString();
  }

  private async fetchResponse(url: string, init: RequestInit, maxBytes: number): Promise<Response> {
    let currentUrl = url;
    let currentInit = init;
    for (let redirects = 0; redirects <= 3; redirects += 1) {
      const response = await this.fetchImpl(currentUrl, {
        ...currentInit,
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status < 300 || response.status >= 400) return response;
      if (redirects === 3) {
        await response.body?.cancel().catch(() => undefined);
        throw new BoxOAuthError("BOX_OAUTH_INVALID_RESPONSE", "Box redirected too many times.");
      }
      const location = response.headers.get("location");
      if (!location) {
        await response.body?.cancel().catch(() => undefined);
        throw new BoxOAuthError("BOX_OAUTH_INVALID_RESPONSE", "Box returned an invalid redirect.");
      }
      await response.body?.cancel().catch(() => undefined);
      const next = new URL(location, currentUrl);
      const trusted = next.protocol === "https:" &&
        (next.hostname === "api.box.com" || next.hostname.endsWith(".box.com"));
      if (!trusted) {
        throw new BoxOAuthError("BOX_OAUTH_INVALID_RESPONSE", "Box redirected to an untrusted host.");
      }
      currentUrl = next.toString();
      if (next.hostname === "api.box.com") currentInit = init;
      else currentInit = { ...init, headers: new Headers() };
    }
    throw new BoxOAuthError("BOX_OAUTH_INVALID_RESPONSE", "Box redirect handling failed.");
  }

  private async requestJson(path: string, init: RequestInit): Promise<unknown> {
    const response = await this.fetchResponse(`${this.apiBase}${path}`, init, 2 * 1024 * 1024);
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw boxErrorForStatus(response.status);
    }
    const bytes = await readBounded(response, 2 * 1024 * 1024);
    try {
      return JSON.parse(bytes.toString("utf8")) as unknown;
    } catch {
      throw new BoxOAuthError("BOX_OAUTH_INVALID_RESPONSE", "Box returned unreadable metadata.");
    }
  }

  async exchangeCode({ code, codeVerifier }: BoxCodeExchangeRequest): Promise<BoxTokenSet> {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: this.clientId,
      client_secret: this.clientSecret,
      redirect_uri: this.redirectUri,
      code_verifier: codeVerifier,
    });
    const response = await this.fetchResponse(`${this.apiBase}/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    }, 64 * 1024);
    if (!response.ok) throw boxErrorForStatus(response.status);
    const data = await response.json().catch(() => null) as {
      access_token?: unknown;
      refresh_token?: unknown;
      expires_in?: unknown;
      scope?: unknown;
      token_type?: unknown;
    } | null;
    if (
      !data ||
      typeof data.access_token !== "string" ||
      typeof data.expires_in !== "number" ||
      !Number.isFinite(data.expires_in) ||
      data.expires_in <= 0
    ) {
      throw new BoxOAuthError("BOX_OAUTH_INVALID_RESPONSE", "Box returned invalid token data.");
    }
    const scopes = typeof data.scope === "string"
      ? data.scope.split(/\s+/).filter(Boolean)
      : [];
    if (!scopes.includes("root_readonly")) {
      throw new BoxOAuthError("BOX_RESTRICTED", "Box did not grant the required read-only scope.");
    }
    return {
      accessToken: data.access_token,
      refreshToken: typeof data.refresh_token === "string" ? data.refresh_token : null,
      expiresInSeconds: data.expires_in,
      scopes,
      tokenType: typeof data.token_type === "string" ? data.token_type : "bearer",
    };
  }

  async getAccount(accessToken: string): Promise<BoxAccount> {
    const data = await this.requestJson("/2.0/users/me?fields=id,name,login", {
      headers: { authorization: `Bearer ${accessToken}` },
    }) as { id?: unknown; name?: unknown; login?: unknown };
    if (typeof data?.id !== "string" || !data.id) {
      throw new BoxOAuthError("BOX_OAUTH_INVALID_RESPONSE", "Box returned an invalid account.");
    }
    return {
      id: data.id,
      name: typeof data.name === "string" ? data.name : null,
      email: typeof data.login === "string" ? data.login : null,
    };
  }

  async getFolder(accessToken: string, folderId: string): Promise<BoxOAuthFolder> {
    const id = requireBoxId(folderId);
    const data = await this.requestJson(`/2.0/folders/${id}?fields=id,name,parent`, {
      headers: { authorization: `Bearer ${accessToken}` },
    }) as { id?: unknown; name?: unknown; parent?: { id?: unknown } | null };
    if (typeof data?.id !== "string" || typeof data.name !== "string") {
      throw new BoxOAuthError("BOX_OAUTH_INVALID_RESPONSE", "Box returned invalid folder data.");
    }
    return {
      id: data.id,
      name: data.name,
      parentId: typeof data.parent?.id === "string" ? data.parent.id : null,
    };
  }

  async listFolder(accessToken: string, folderId: string): Promise<BoxFolderEntry[]> {
    const id = requireBoxId(folderId);
    const data = await this.requestJson(
      `/2.0/folders/${id}/items?fields=id,type,name,size,mime_type,file_version,parent&limit=200`,
      { headers: { authorization: `Bearer ${accessToken}` } },
    ) as { entries?: unknown[] };
    if (!Array.isArray(data?.entries)) {
      throw new BoxOAuthError("BOX_OAUTH_INVALID_RESPONSE", "Box returned invalid folder items.");
    }
    return data.entries.map((entry) => {
      const item = entry as Record<string, unknown>;
      const type = item.type === "folder" ? "folder" : "file";
      const idValue = typeof item.id === "string" ? item.id : "";
      const name = typeof item.name === "string" ? item.name : "";
      if (!idValue || !name) {
        throw new BoxOAuthError("BOX_OAUTH_INVALID_RESPONSE", "Box returned an invalid item.");
      }
      return {
        type,
        id: idValue,
        name,
        parentId:
          typeof (item.parent as { id?: unknown } | undefined)?.id === "string"
            ? ((item.parent as { id: string }).id)
            : null,
        size: typeof item.size === "number" ? item.size : null,
        mime: typeof item.mime_type === "string" ? item.mime_type : null,
        versionId:
          typeof (item.file_version as { id?: unknown } | undefined)?.id === "string"
            ? ((item.file_version as { id: string }).id)
            : null,
      };
    });
  }

  async getFile(accessToken: string, fileId: string): Promise<BoxOAuthFile> {
    const id = requireBoxId(fileId);
    const data = await this.requestJson(
      `/2.0/files/${id}?fields=id,name,size,mime_type,file_version,parent`,
      { headers: { authorization: `Bearer ${accessToken}` } },
    ) as {
      id?: unknown;
      name?: unknown;
      size?: unknown;
      mime_type?: unknown;
      file_version?: { id?: unknown; modified_at?: unknown };
      parent?: { id?: unknown } | null;
    };
    if (
      typeof data?.id !== "string" ||
      typeof data.name !== "string" ||
      typeof data.file_version?.id !== "string"
    ) {
      throw new BoxOAuthError("BOX_OAUTH_INVALID_RESPONSE", "Box returned invalid file data.");
    }
    return {
      id: data.id,
      name: data.name,
      size: typeof data.size === "number" ? data.size : 0,
      mime: typeof data.mime_type === "string" ? data.mime_type : "application/octet-stream",
      versionId: data.file_version.id,
      parentId: typeof data.parent?.id === "string" ? data.parent.id : null,
      modifiedAt:
        typeof data.file_version.modified_at === "string"
          ? data.file_version.modified_at
          : null,
    };
  }

  async downloadFile(accessToken: string, fileId: string): Promise<Buffer> {
    const id = requireBoxId(fileId);
    const response = await this.fetchResponse(
      `${this.apiBase}/2.0/files/${id}/content`,
      { headers: { authorization: `Bearer ${accessToken}` } },
      MAX_DOWNLOAD_BYTES,
    );
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw boxErrorForStatus(response.status);
    }
    return readBounded(response, MAX_DOWNLOAD_BYTES);
  }

  async revoke(token: string): Promise<void> {
    const response = await this.fetchResponse(`${this.apiBase}/oauth2/revoke`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        token,
      }),
    }, 64 * 1024);
    if (!response.ok) throw boxErrorForStatus(response.status);
    await response.body?.cancel().catch(() => undefined);
  }
}
