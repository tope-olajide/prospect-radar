import { ProviderError } from "@/integrations/provider-types";
import {
  safeFetchDetailed,
  validateUrl,
  type ResolvedAddress,
  type SafeHttpTransport,
} from "@/lib/safe-http";

export type BoardKind = "greenhouse" | "lever";

export interface JobBoardResult {
  id: string;
  title: string;
  url: string;
  source: string;
  provider: "publicboards";
  board: BoardKind;
  boardToken: string;
  organization: string;
  location: string | null;
  excerpt: string;
  description: string;
  publishedAt: string | null;
  observedAt: string;
  externalId: string;
  applicationUrl: string;
}

function decode(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function textValue(value: unknown, maximum = 1000): string {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

function dateValue(value: unknown): string | null {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) return null;
  return new Date(value).toISOString();
}

function boardUrl(kind: BoardKind, token: string): string {
  return kind === "greenhouse"
    ? `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=true`
    : `https://api.lever.co/v0/postings/${encodeURIComponent(token)}?mode=json`;
}

function allowedHost(kind: BoardKind): string {
  return kind === "greenhouse" ? "boards-api.greenhouse.io" : "api.lever.co";
}

export function normalizeJobBoardItem(
  raw: unknown,
  source: string,
  options: { board?: BoardKind; boardToken?: string; observedAt?: string } = {},
): JobBoardResult | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const board = options.board;
  if (board === "greenhouse") {
    const url = typeof item.absolute_url === "string" ? validateUrl(item.absolute_url, ["https"]) : null;
    const title = textValue(item.title, 300);
    const externalId = item.id === undefined ? "" : String(item.id);
    if (!url || !title || !externalId) return null;
    const location = (item.location as Record<string, unknown> | undefined)?.name;
    const description = decode(textValue(item.content, 20_000));
    return {
      id: `greenhouse:${options.boardToken ?? "board"}:${externalId}`,
      title,
      url: url.toString(),
      source,
      provider: "publicboards",
      board,
      boardToken: options.boardToken ?? "",
      organization: textValue((item.metadata as Array<Record<string, unknown>> | undefined)?.[0]?.value, 200),
      location: textValue(location, 200) || null,
      excerpt: description.slice(0, 500),
      description,
      publishedAt: dateValue(item.updated_at ?? item.first_published),
      observedAt: options.observedAt ?? new Date().toISOString(),
      externalId,
      applicationUrl: url.toString(),
    };
  }
  if (board === "lever") {
    const url =
      typeof item.hostedUrl === "string"
        ? validateUrl(item.hostedUrl, ["https"])
        : typeof item.applyUrl === "string"
          ? validateUrl(item.applyUrl, ["https"])
          : null;
    const title = textValue(item.text, 300);
    const externalId = item.id === undefined ? "" : String(item.id);
    if (!url || !title || !externalId) return null;
    const categories = (item.categories as Record<string, unknown> | undefined) ?? {};
    const description = decode(
      textValue(item.descriptionPlain) || textValue(item.description ?? item.lists, 20_000),
    );
    return {
      id: `lever:${options.boardToken ?? "board"}:${externalId}`,
      title,
      url: url.toString(),
      source,
      provider: "publicboards",
      board,
      boardToken: options.boardToken ?? "",
      organization: options.boardToken ?? "",
      location: textValue(categories.location, 200) || null,
      excerpt: description.slice(0, 500),
      description,
      publishedAt: dateValue(item.createdAt),
      observedAt: options.observedAt ?? new Date().toISOString(),
      externalId,
      applicationUrl: url.toString(),
    };
  }

  const url =
    typeof item.url === "string"
      ? validateUrl(item.url, ["https", "http"])
      : typeof item.absolute_url === "string"
        ? validateUrl(item.absolute_url, ["https"])
        : typeof item.hostedUrl === "string"
          ? validateUrl(item.hostedUrl, ["https"])
          : null;
  const title = textValue(item.title ?? item.text, 300);
  const externalId = item.id === undefined ? "" : String(item.id);
  if (!url || !title || !externalId) return null;
  const locationRecord = item.location as Record<string, unknown> | string | undefined;
  const location =
    typeof locationRecord === "string" ? locationRecord : textValue(locationRecord?.name, 200);
  const description = decode(textValue(item.description ?? item.content, 20_000));
  return {
    id: `${source}:${externalId}`,
    title,
    url: url.toString(),
    source,
    provider: "publicboards",
    board: "greenhouse",
    boardToken: "",
    organization: textValue(item.company_name ?? item.company, 200),
    location: location || null,
    excerpt: description.slice(0, 500),
    description,
    publishedAt: dateValue(item.updated_at ?? item.updatedAt ?? item.createdAt),
    observedAt: options.observedAt ?? new Date().toISOString(),
    externalId,
    applicationUrl: url.toString(),
  };
}

export function parseJobsPage(text: string, source: string): JobBoardResult[] {
  let data: unknown;
  try {
    data = JSON.parse(text) as unknown;
  } catch {
    return [];
  }
  const items =
    Array.isArray(data)
      ? data
      : data && typeof data === "object" && Array.isArray((data as { jobs?: unknown }).jobs)
        ? ((data as { jobs: unknown[] }).jobs)
        : [];
  const seen = new Set<string>();
  const results: JobBoardResult[] = [];
  for (const item of items) {
    const normalized = normalizeJobBoardItem(item, source);
    if (normalized && !seen.has(normalized.id)) {
      seen.add(normalized.id);
      results.push(normalized);
    }
  }
  return results;
}

export async function fetchPublicBoard(input: {
  board: BoardKind;
  token: string;
  source?: string;
  query?: string;
  now?: () => Date;
  transport?: SafeHttpTransport;
  resolve?: (hostname: string) => Promise<ResolvedAddress[]>;
  timeoutMs?: number;
}): Promise<JobBoardResult[]> {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(input.token)) {
    throw new ProviderError("INVALID_RESPONSE", "That public board identifier is not valid.");
  }
  const observedAt = (input.now?.() ?? new Date()).toISOString();
  let result;
  try {
    result = await safeFetchDetailed(new URL(boardUrl(input.board, input.token)), {
      allowedSchemes: ["https"],
      allowedHosts: [allowedHost(input.board)],
      maxBytes: 4 * 1024 * 1024,
      maxRedirects: 2,
      timeoutMs: input.timeoutMs ?? 20_000,
      resolve: input.resolve,
      transport: input.transport,
      headers: { Accept: "application/json", "User-Agent": "ProspectRadar/1.0" },
    });
  } catch {
    throw new ProviderError("PROVIDER_UNAVAILABLE", "The public board could not be read safely.");
  }
  let data: unknown;
  try {
    data = JSON.parse(result.text) as unknown;
  } catch {
    throw new ProviderError("INVALID_RESPONSE", "The public board returned an unreadable response.");
  }
  const items =
    Array.isArray(data)
      ? data
      : data && typeof data === "object" && Array.isArray((data as { jobs?: unknown }).jobs)
        ? ((data as { jobs: unknown[] }).jobs)
        : null;
  if (!items) {
    throw new ProviderError("INVALID_RESPONSE", "The public board returned an unexpected response.");
  }
  const queryTerms = (input.query ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter((term) => term.length > 2);
  const seen = new Set<string>();
  const results: JobBoardResult[] = [];
  for (const item of items) {
    const normalized = normalizeJobBoardItem(item, input.source ?? "publicboards", {
      board: input.board,
      boardToken: input.token,
      observedAt,
    });
    if (!normalized || seen.has(normalized.id)) continue;
    if (
      queryTerms.length > 0 &&
      !queryTerms.some((term) =>
        `${normalized.title} ${normalized.description} ${normalized.location ?? ""}`
          .toLowerCase()
          .includes(term),
      )
    ) {
      continue;
    }
    seen.add(normalized.id);
    results.push(normalized);
  }
  return results;
}
