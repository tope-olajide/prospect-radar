import { randomUUID } from "node:crypto";
import {
  BoxOAuthError,
  type BoxAccount,
  type BoxAuthorizationRequest,
  type BoxCodeExchangeRequest,
  type BoxFolderEntry,
  type BoxOAuthFile,
  type BoxOAuthFolder,
  type BoxOAuthProvider,
  type BoxTokenSet,
} from "./oauth";

export interface BoxDoubleFile extends BoxOAuthFile {
  accountId: string;
  content: Buffer;
}

export interface BoxDoubleFolder extends BoxOAuthFolder {
  accountId: string;
}

/**
 * Deterministic provider double for OAuth, folder and import tests. It stores
 * synthetic files only and never makes network requests.
 */
export class BoxOAuthProviderDouble implements BoxOAuthProvider {
  readonly scopes = ["root_readonly"];
  readonly redirectUri: string;
  readonly codes = new Map<string, { accountId: string; scopes: string[] }>();
  readonly revokedTokens: string[] = [];
  readonly folders = new Map<string, BoxDoubleFolder>();
  readonly files = new Map<string, BoxDoubleFile>();
  readonly accounts = new Map<string, BoxAccount>();

  exchangeError: BoxOAuthError | null = null;
  accountError: BoxOAuthError | null = null;
  folderError: BoxOAuthError | null = null;
  listError: BoxOAuthError | null = null;
  fileError: BoxOAuthError | null = null;
  downloadError: BoxOAuthError | null = null;
  private readonly expiredTokens = new Set<string>();
  private readonly scopeByToken = new Map<string, string[]>();

  constructor(options: { redirectUri?: string } = {}) {
    this.redirectUri =
      options.redirectUri ?? "https://stage.example.test/api/stage/box/callback";
  }

  addAccount(account: BoxAccount): void {
    this.accounts.set(account.id, account);
  }

  addCode(code: string, accountId: string, scopes = ["root_readonly"]): void {
    this.codes.set(code, { accountId, scopes });
  }

  addFolder(folder: BoxDoubleFolder): void {
    this.folders.set(folder.id, folder);
  }

  addFile(file: BoxDoubleFile): void {
    this.files.set(file.id, file);
  }

  expireToken(token: string): void {
    this.expiredTokens.add(token);
  }

  authorizationUrl({ state, codeChallenge }: BoxAuthorizationRequest): string {
    const url = new URL("https://account.box.test/api/oauth2/authorize");
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", "test-box-client");
    url.searchParams.set("redirect_uri", this.redirectUri);
    url.searchParams.set("scope", this.scopes.join(" "));
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    return url.toString();
  }

  private accountIdForToken(token: string): string {
    if (this.expiredTokens.has(token)) {
      throw new BoxOAuthError("BOX_REAUTH", "Box access has expired.", false);
    }
    if (!this.revokedTokens.includes(token) && token.startsWith("access:")) {
      const accountId = token.slice("access:".length);
      if (this.accounts.has(accountId)) return accountId;
    }
    throw new BoxOAuthError("BOX_REAUTH", "Box access is no longer valid.", false);
  }

  async exchangeCode({ code }: BoxCodeExchangeRequest): Promise<BoxTokenSet> {
    if (this.exchangeError) throw this.exchangeError;
    const granted = this.codes.get(code);
    if (!granted) throw new BoxOAuthError("BOX_OAUTH_DENIED", "The Box authorization was denied.");
    const accessToken = `access:${granted.accountId}`;
    const refreshToken = `refresh:${granted.accountId}`;
    this.scopeByToken.set(accessToken, granted.scopes);
    this.scopeByToken.set(refreshToken, granted.scopes);
    return {
      accessToken,
      refreshToken,
      expiresInSeconds: 3600,
      scopes: granted.scopes,
      tokenType: "bearer",
    };
  }

  async getAccount(accessToken: string): Promise<BoxAccount> {
    if (this.accountError) throw this.accountError;
    const accountId = this.accountIdForToken(accessToken);
    return this.accounts.get(accountId)!;
  }

  async getFolder(accessToken: string, folderId: string): Promise<BoxOAuthFolder> {
    if (this.folderError) throw this.folderError;
    const accountId = this.accountIdForToken(accessToken);
    const folder = this.folders.get(folderId);
    if (!folder || folder.accountId !== accountId) {
      throw new BoxOAuthError("BOX_NOT_FOUND", "That Box folder is not available.");
    }
    return { id: folder.id, name: folder.name, parentId: folder.parentId };
  }

  async listFolder(accessToken: string, folderId: string): Promise<BoxFolderEntry[]> {
    if (this.listError) throw this.listError;
    const accountId = this.accountIdForToken(accessToken);
    const folder = this.folders.get(folderId);
    if (!folder || folder.accountId !== accountId) {
      throw new BoxOAuthError("BOX_NOT_FOUND", "That Box folder is not available.");
    }
    return [
      ...[...this.folders.values()]
        .filter((entry) => entry.accountId === accountId && entry.parentId === folderId)
        .map((entry) => ({
          type: "folder" as const,
          id: entry.id,
          name: entry.name,
          parentId: entry.parentId,
          size: null,
          mime: null,
          versionId: null,
        })),
      ...[...this.files.values()]
        .filter((entry) => entry.accountId === accountId && entry.parentId === folderId)
        .map((entry) => ({
          type: "file" as const,
          id: entry.id,
          name: entry.name,
          parentId: entry.parentId,
          size: entry.size,
          mime: entry.mime,
          versionId: entry.versionId,
        })),
    ];
  }

  async getFile(accessToken: string, fileId: string): Promise<BoxOAuthFile> {
    if (this.fileError) throw this.fileError;
    const accountId = this.accountIdForToken(accessToken);
    const file = this.files.get(fileId);
    if (!file || file.accountId !== accountId) {
      throw new BoxOAuthError("BOX_NOT_FOUND", "That Box file is not available.");
    }
    return {
      id: file.id,
      name: file.name,
      size: file.size,
      mime: file.mime,
      versionId: file.versionId,
      parentId: file.parentId,
      modifiedAt: file.modifiedAt,
    };
  }

  async downloadFile(accessToken: string, fileId: string): Promise<Buffer> {
    if (this.downloadError) throw this.downloadError;
    const accountId = this.accountIdForToken(accessToken);
    const file = this.files.get(fileId);
    if (!file || file.accountId !== accountId) {
      throw new BoxOAuthError("BOX_NOT_FOUND", "That Box file is not available.");
    }
    return Buffer.from(file.content);
  }

  async revoke(token: string): Promise<void> {
    this.revokedTokens.push(token);
  }
}

/**
 * Local staging browser double. The authorization URL immediately simulates an
 * approved consent and returns to the local callback. Never enable this in a
 * deployed environment; it exists only behind an explicit local env flag.
 */
export class LocalBrowserBoxProviderDouble extends BoxOAuthProviderDouble {
  constructor(redirectUri: string) {
    super({ redirectUri });
    this.addAccount({
      id: "browser-box-account",
      email: "box-owner@example.test",
      name: "Browser Box Owner",
    });
    this.addFolder({
      id: "0",
      accountId: "browser-box-account",
      name: "All files",
      parentId: null,
    });
    this.addFolder({
      id: "approved-folder",
      accountId: "browser-box-account",
      name: "Approved evidence",
      parentId: "0",
    });
    this.addFile({
      id: "browser-evidence-file",
      accountId: "browser-box-account",
      name: "staging-evidence.txt",
      parentId: "approved-folder",
      size: 33,
      mime: "text/plain",
      versionId: "browser-v1",
      modifiedAt: "2026-12-30T00:00:00.000Z",
      content: Buffer.from("Deterministic Box evidence text."),
    });
  }

  override authorizationUrl(input: BoxAuthorizationRequest): string {
    const code = `browser-${randomUUID()}`;
    this.addCode(code, "browser-box-account", this.scopes);
    const url = new URL(this.redirectUri);
    url.searchParams.set("code", code);
    url.searchParams.set("state", input.state);
    return url.toString();
  }
}
