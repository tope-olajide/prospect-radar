import {
  cacheKey,
  cleanQuery,
  firstExtraction,
  integerValue,
  paidCall,
  searchResults,
  usageFrom,
  type ConnectorAdapter,
  type ConnectorFactoryInput,
} from "@/integrations/connector";

export function tavilyAdapterFactory(input: ConnectorFactoryInput): ConnectorAdapter | null {
  if (!input.available) return null;
  const { send, budget, contextKey } = input;
  return {
    provider: "tavily",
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
        "tavily",
        "search",
        text,
        maximum,
      ]);
      return paidCall(budget, key, "search", async () => {
        const payload = await send({
          operation: "search",
          method: "POST",
          path: "search",
          body: { query: text, max_results: maximum, search_depth: "basic" },
        });
        return searchResults(payload, "tavily", maximum);
      });
    },
    async extract(url, options) {
      const key = cacheKey([contextKey, options?.contextKey, "tavily", "extract", url]);
      return paidCall(budget, key, "extract", async () => {
        const payload = await send({
          operation: "extract",
          method: "POST",
          path: "extract",
          body: { urls: [url], extract_depth: "basic" },
        });
        const result = firstExtraction(payload, "tavily", url);
        if (!result) throw new Error("Tavily returned no page text.");
        return result;
      });
    },
    async usage() {
      const payload = await send({ operation: "usage", method: "GET", path: "usage" });
      return usageFrom(payload, "credit");
    },
  };
}
