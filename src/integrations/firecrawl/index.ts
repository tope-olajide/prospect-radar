import {
  cacheKey,
  cleanQuery,
  firstExtraction,
  integerValue,
  mappedUrls,
  paidCall,
  searchResults,
  usageFrom,
  type ConnectorAdapter,
  type ConnectorFactoryInput,
} from "@/integrations/connector";

export function firecrawlAdapterFactory(input: ConnectorFactoryInput): ConnectorAdapter | null {
  if (!input.available) return null;
  const { send, budget, contextKey } = input;
  return {
    provider: "firecrawl",
    async search(query, options) {
      const text = cleanQuery(query);
      const maximum = integerValue(
        typeof options === "number" ? options : options?.maxResults,
        1,
        20,
        5,
      );
      const key = cacheKey([
        contextKey,
        typeof options === "object" ? options?.contextKey : undefined,
        "firecrawl",
        "search",
        text,
        maximum,
      ]);
      return paidCall(budget, key, "search", async () => {
        const payload = await send({
          operation: "search",
          method: "POST",
          path: "search",
          body: { query: text, limit: maximum, sources: ["web"], scrapeOptions: { formats: ["markdown"] } },
        });
        return searchResults(payload, "firecrawl", maximum);
      });
    },
    async extract(url, options) {
      const key = cacheKey([contextKey, options?.contextKey, "firecrawl", "scrape", url]);
      return paidCall(budget, key, "scrape", async () => {
        const payload = await send({
          operation: "scrape",
          method: "POST",
          path: "scrape",
          body: { url, formats: ["markdown"] },
        });
        const result = firstExtraction(payload, "firecrawl", url);
        if (!result) throw new Error("Firecrawl returned no page text.");
        return result;
      });
    },
    async map(url, options) {
      const limit = integerValue(options?.limit, 1, 50, 20);
      const key = cacheKey([contextKey, "firecrawl", "map", url, limit]);
      return paidCall(budget, key, "map", async () => {
        const payload = await send({
          operation: "map",
          method: "POST",
          path: "map",
          body: { url, limit },
        });
        return mappedUrls(payload, limit);
      });
    },
    async usage() {
      const payload = await send({ operation: "usage", method: "GET", path: "usage" });
      return usageFrom(payload, "credit");
    },
  };
}
