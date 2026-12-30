import {
  cacheKey,
  cleanQuery,
  firstExtraction,
  integerValue,
  paidCall,
  searchResults,
  type ConnectorAdapter,
  type ConnectorFactoryInput,
} from "@/integrations/connector";

export function parallelAdapterFactory(input: ConnectorFactoryInput): ConnectorAdapter | null {
  if (!input.available) return null;
  const { send, budget, contextKey } = input;
  return {
    provider: "parallel",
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
        "parallel",
        "search",
        text,
        maximum,
      ]);
      return paidCall(budget, key, "search", async () => {
        const payload = await send({
          operation: "search",
          method: "POST",
          path: "search",
          body: { query: text, mode: "one-shot", max_results: maximum },
        });
        return searchResults(payload, "parallel", maximum);
      });
    },
    async extract(url, options) {
      const key = cacheKey([contextKey, options?.contextKey, "parallel", "extract", url]);
      return paidCall(budget, key, "extract", async () => {
        const payload = await send({
          operation: "extract",
          method: "POST",
          path: "extract",
          body: { urls: [url], mode: "one-shot" },
        });
        const result = firstExtraction(payload, "parallel", url);
        if (!result) throw new Error("Parallel returned no page text.");
        return result;
      });
    },
  };
}
