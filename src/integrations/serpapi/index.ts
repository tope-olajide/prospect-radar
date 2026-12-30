import crypto from "node:crypto";
import {
  NO_BUDGET,
  ProviderError,
  type BudgetGuard,
  type GatewaySend,
} from "@/integrations/provider-types";
import { redactQueryCredentials } from "@/integrations/provider-http";
import { validateUrl } from "@/lib/safe-http";

export interface SerpApiJob {
  id: string;
  title: string;
  link: string;
  applicationLink: string;
  company: string;
  location: string;
  snippet: string;
  postedAt: string | null;
  provider: "serpapi";
}

export interface SerpApiAdapter {
  search(
    query: string,
    options?: number | { pages?: number; contextKey?: string },
  ): Promise<SerpApiJob[]>;
  redactCredentials(query: string): string;
}

function cacheKey(parts: unknown[]): string {
  return crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function cleanQuery(query: string): string {
  const value = query.trim();
  if (!value || value.length > 200) {
    throw new ProviderError("INVALID_RESPONSE", "The SerpApi query must be between 1 and 200 characters.");
  }
  return value;
}

function textValue(value: unknown, maximum = 1000): string {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

function parseLink(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const parsed = validateUrl(value, ["https", "http"]);
  return parsed ? parsed.toString() : null;
}

function dateValue(value: unknown): string | null {
  if (typeof value === "string" && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
  if (typeof value === "number" && Number.isFinite(value)) {
    const date = new Date(value > 10_000_000_000 ? value : value * 1000);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  return null;
}

export function serpApiAdapterFactory(input: {
  available: boolean;
  send: GatewaySend;
  budget?: BudgetGuard;
  contextKey?: string;
}): SerpApiAdapter | null {
  if (!input.available) return null;
  const budget = input.budget ?? NO_BUDGET;
  return {
    async search(query, options) {
      const text = cleanQuery(query);
      const pages = Math.max(
        1,
        Math.min(5, typeof options === "number" ? 1 : options?.pages ?? 1),
      );
      const contextKey = typeof options === "object" ? options.contextKey : undefined;
      const seen = new Set<string>();
      const results: SerpApiJob[] = [];
      for (let page = 1; page <= pages; page += 1) {
        const key = cacheKey([input.contextKey, contextKey, "serpapi", "search", text, page]);
        await budget.reserve(key, "search", 1);
        try {
          const payload = (await input.send({
            operation: "search",
            method: "GET",
            path: "search",
            query: {
              engine: "google_jobs",
              q: text,
              page: String(page),
              num: "10",
            },
          })) as { jobs_results?: unknown };
          if (!Array.isArray(payload.jobs_results)) {
            throw new ProviderError("INVALID_RESPONSE", "SerpApi returned an unexpected jobs response.");
          }
          if (payload.jobs_results.length === 0) {
            await budget.reconcile(key, 1);
            break;
          }
          for (const raw of payload.jobs_results) {
            const job = raw as Record<string, unknown>;
            const title = textValue(job.title, 300);
            const applyOptions = Array.isArray(job.apply_options) ? job.apply_options : [];
            const applyLink = parseLink((applyOptions[0] as Record<string, unknown> | undefined)?.link);
            const sourceLink = parseLink(job.share_link) ?? parseLink(job.link);
            const source = applyLink ?? sourceLink;
            if (!title || !source || seen.has(source)) continue;
            seen.add(source);
            results.push({
              id: textValue(job.job_id, 200) || source,
              title,
              link: source,
              applicationLink: applyLink ?? source,
              company: textValue(job.company_name, 200),
              location: textValue(job.location, 200),
              snippet: textValue(job.description, 1200),
              postedAt: dateValue(job.detected_extensions && (job.detected_extensions as Record<string, unknown>).posted_at),
              provider: "serpapi",
            });
          }
          await budget.reconcile(key, 1);
          if (!Array.isArray(payload.jobs_results) || payload.jobs_results.length < 10) break;
        } catch (error) {
          await budget.reconcile(key, null);
          throw error;
        }
      }
      return results;
    },
    redactCredentials(query) {
      return redactQueryCredentials(query);
    },
  };
}
