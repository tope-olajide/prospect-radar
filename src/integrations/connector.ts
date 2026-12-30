import crypto from "node:crypto";
import { validateUrl } from "@/lib/safe-http";
import {
  NO_BUDGET,
  ProviderError,
  type BudgetGuard,
  type GatewaySend,
} from "@/integrations/provider-types";

export interface ProviderSearchResult {
  id: string;
  title: string;
  url: string;
  excerpt: string;
  publishedAt: string | null;
  provider: string;
  organization?: string | null;
  location?: string | null;
}

export interface ProviderExtraction {
  url: string;
  title: string;
  text: string;
  provider: string;
}

export interface ProviderMappedUrl {
  url: string;
}

export interface ProviderUsage {
  used: number | null;
  remaining: number | null;
  unit: string;
}

export interface ConnectorAdapter {
  readonly provider: string;
  search(
    query: string,
    options?: number | { maxResults?: number; contextKey?: string },
  ): Promise<ProviderSearchResult[]>;
  extract?(url: string, options?: { contextKey?: string }): Promise<ProviderExtraction>;
  map?(url: string, options?: { limit?: number }): Promise<ProviderMappedUrl[]>;
  usage?(): Promise<ProviderUsage>;
  session?(url: string, options?: { contextKey?: string; timeoutMs?: number }): Promise<ProviderExtraction>;
}

export interface ConnectorFactoryInput {
  available: boolean;
  send: GatewaySend;
  budget?: BudgetGuard;
  now?: () => Date;
  contextKey?: string;
}

export function cleanQuery(query: string): string {
  const value = query.trim();
  if (!value || value.length > 200) {
    throw new ProviderError("INVALID_RESPONSE", "The provider query must be between 1 and 200 characters.");
  }
  return value;
}

export function textValue(value: unknown, maximum = 2000): string {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

export function integerValue(value: unknown, minimum: number, maximum: number, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value)
    ? Math.max(minimum, Math.min(maximum, value))
    : fallback;
}

export function dateValue(value: unknown): string | null {
  return typeof value === "string" && !Number.isNaN(Date.parse(value))
    ? new Date(value).toISOString()
    : null;
}

export function permittedUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const parsed = validateUrl(value, ["https", "http"]);
  return parsed ? parsed.toString() : null;
}

export function cacheKey(parts: unknown[]): string {
  return crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export async function paidCall<T>(
  budget: BudgetGuard | undefined,
  key: string,
  operation: string,
  call: () => Promise<T>,
): Promise<T> {
  const guard = budget ?? NO_BUDGET;
  await guard.reserve(key, operation, 1);
  try {
    const result = await call();
    await guard.reconcile(key, 1);
    return result;
  } catch (error) {
    await guard.reconcile(key, null);
    throw error;
  }
}

function listFrom(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];
  const record = payload as Record<string, unknown>;
  for (const key of ["results", "data", "items", "web", "links"]) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
  }
  if (record.data && typeof record.data === "object") return listFrom(record.data);
  return [];
}

export function searchResults(payload: unknown, provider: string, maximum = 25): ProviderSearchResult[] {
  const results: ProviderSearchResult[] = [];
  const seen = new Set<string>();
  for (const raw of listFrom(payload)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const url = permittedUrl(item.url ?? item.link ?? item.sourceUrl ?? item.href);
    const title = textValue(item.title ?? item.name, 300);
    if (!url || !title || seen.has(url)) continue;
    seen.add(url);
    results.push({
      id: textValue(item.id, 200) || textValue(item.externalId, 200) || url,
      title,
      url,
      excerpt: textValue(
        item.description ?? item.excerpt ?? item.content ?? item.snippet ?? item.markdown ?? item.text,
        1600,
      ),
      publishedAt: dateValue(item.publishedAt ?? item.publishedDate ?? item.published_at ?? item.date),
      provider,
      organization: textValue(item.organization ?? item.company ?? item.companyName, 200) || null,
      location: textValue(item.location, 200) || null,
    });
    if (results.length >= maximum) break;
  }
  return results;
}

function firstObject(payload: unknown): unknown {
  let current = payload;
  for (let depth = 0; depth < 4; depth += 1) {
    if (!current || typeof current !== "object") return current;
    const entries = listFrom(current);
    if (entries.length > 0) return entries[0];
    const record = current as Record<string, unknown>;
    if (record.data && typeof record.data === "object") {
      current = record.data;
      continue;
    }
    return current;
  }
  return current;
}

export function firstExtraction(
  payload: unknown,
  provider: string,
  fallbackUrl: string,
): ProviderExtraction | null {
  const source = firstObject(payload);
  if (!source || typeof source !== "object") return null;
  const record = source as Record<string, unknown>;
  const metadata =
    record.metadata && typeof record.metadata === "object"
      ? (record.metadata as Record<string, unknown>)
      : {};
  const text = textValue(
    record.markdown ?? record.text ?? record.raw_content ?? record.content ?? record.body,
    20_000,
  );
  if (!text) return null;
  return {
    url: permittedUrl(record.url ?? metadata.sourceURL ?? metadata.url) ?? fallbackUrl,
    title: textValue(record.title ?? metadata.title, 300),
    text,
    provider,
  };
}

export function mappedUrls(payload: unknown, limit: number): ProviderMappedUrl[] {
  const values = listFrom(payload);
  const urls: ProviderMappedUrl[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const raw =
      typeof value === "string"
        ? value
        : value && typeof value === "object"
          ? (value as Record<string, unknown>).url
          : null;
    const url = permittedUrl(raw);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    urls.push({ url });
    if (urls.length >= limit) break;
  }
  return urls;
}

export function usageFrom(payload: unknown, unit = "credit"): ProviderUsage {
  const record =
    payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const data =
    record.data && typeof record.data === "object"
      ? (record.data as Record<string, unknown>)
      : record;
  const number = (...keys: string[]): number | null => {
    for (const key of keys) {
      const value = data[key];
      if (typeof value === "number" && Number.isFinite(value)) return value;
    }
    return null;
  };
  return {
    used: number("used", "creditsUsed", "usage"),
    remaining: number("remaining", "creditsRemaining", "balance", "credits"),
    unit: textValue(data.unit, 40) || unit,
  };
}
