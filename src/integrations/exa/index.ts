import crypto from "node:crypto";
import {
  NO_BUDGET,
  ProviderError,
  type BudgetGuard,
  type GatewaySend,
} from "@/integrations/provider-types";
import { validateUrl } from "@/lib/safe-http";

export interface ExaSearchResult {
  id: string;
  title: string;
  url: string;
  excerpt: string;
  publishedAt: string | null;
  provider: "exa";
}

export interface ExaContentsResult {
  url: string;
  text: string;
}

export interface ExaAdapter {
  search(
    query: string,
    options?: number | { maxResults?: number; contextKey?: string },
  ): Promise<ExaSearchResult[]>;
  fetchContent(url: string, options?: { contextKey?: string }): Promise<ExaContentsResult>;
}

function cacheKey(parts: unknown[]): string {
  return crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function cleanQuery(query: string): string {
  const value = query.trim();
  if (!value || value.length > 200) {
    throw new ProviderError("INVALID_RESPONSE", "The Exa query must be between 1 and 200 characters.");
  }
  return value;
}

function textValue(value: unknown, maximum = 2000): string {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

export function exaAdapterFactory(input: {
  available: boolean;
  send: GatewaySend;
  budget?: BudgetGuard;
  now?: () => Date;
  contextKey?: string;
}): ExaAdapter | null {
  if (!input.available) return null;
  const budget = input.budget ?? NO_BUDGET;
  const now = input.now ?? (() => new Date());

  return {
    async search(query, options) {
      const text = cleanQuery(query);
      const maxResults = Math.max(
        1,
        Math.min(25, typeof options === "number" ? options : options?.maxResults ?? 10),
      );
      const contextKey = typeof options === "object" ? options.contextKey : undefined;
      const key = cacheKey([input.contextKey, contextKey, "exa", "search", text, maxResults]);
      await budget.reserve(key, "search", 1);
      try {
        const payload = (await input.send({
          operation: "search",
          method: "POST",
          path: "search",
          body: {
            query: text,
            numResults: maxResults,
            type: "auto",
            contents: { text: { maxCharacters: 1200 } },
          },
        })) as { results?: unknown };
        if (!Array.isArray(payload.results)) {
          throw new ProviderError("INVALID_RESPONSE", "Exa returned an unexpected search response.");
        }
        const results: ExaSearchResult[] = [];
        for (const raw of payload.results) {
          const item = raw as Record<string, unknown>;
          const url = typeof item.url === "string" ? validateUrl(item.url, ["https"]) : null;
          const title = textValue(item.title, 300);
          if (!url || !title) continue;
          results.push({
            id: textValue(item.id, 200) || url.toString(),
            title,
            url: url.toString(),
            excerpt: textValue(item.text ?? item.excerpt ?? item.summary, 1200),
            publishedAt:
              typeof item.publishedDate === "string" && !Number.isNaN(Date.parse(item.publishedDate))
                ? new Date(item.publishedDate).toISOString()
                : null,
            provider: "exa",
          });
        }
        await budget.reconcile(key, 1);
        return results;
      } catch (error) {
        await budget.reconcile(key, null);
        throw error;
      }
    },

    async fetchContent(url, options) {
      const parsed = validateUrl(url, ["https"]);
      if (!parsed) throw new ProviderError("INVALID_RESPONSE", "That Exa content URL is not permitted.");
      const key = cacheKey([input.contextKey, options?.contextKey, "exa", "contents", parsed.toString()]);
      await budget.reserve(key, "contents", 1);
      try {
        const payload = (await input.send({
          operation: "contents",
          method: "POST",
          path: "contents",
          body: { urls: [parsed.toString()], text: { maxCharacters: 4000 } },
        })) as { results?: unknown };
        if (!Array.isArray(payload.results) || payload.results.length === 0) {
          throw new ProviderError("INVALID_RESPONSE", "Exa returned no page content.");
        }
        const result = payload.results[0] as Record<string, unknown>;
        const text = textValue(result.text, 4000);
        if (!text) throw new ProviderError("INVALID_RESPONSE", "Exa returned no page text.");
        await budget.reconcile(key, 1);
        return { url: parsed.toString(), text };
      } catch (error) {
        await budget.reconcile(key, null);
        throw error;
      }
    },
  };
}
