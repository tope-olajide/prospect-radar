import { validateUrl } from "@/lib/safe-http";

const TRACKING_PARAMETERS = new Set([
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "gclid", "fbclid", "mc_cid", "mc_eid", "ref", "referrer",
]);

export function normalizeUrl(value: string): string | null {
  const parsed = validateUrl(value, ["https", "http"]);
  if (!parsed) return null;
  parsed.hash = "";
  const kept: Array<[string, string]> = [];
  for (const [key, item] of parsed.searchParams.entries()) {
    if (!TRACKING_PARAMETERS.has(key.toLowerCase())) kept.push([key, item]);
  }
  kept.sort(([a], [b]) => a.localeCompare(b));
  parsed.search = "";
  for (const [key, item] of kept) parsed.searchParams.append(key, item);
  if ((parsed.protocol === "https:" && parsed.port === "443") || (parsed.protocol === "http:" && parsed.port === "80")) {
    parsed.port = "";
  }
  return parsed.toString();
}
