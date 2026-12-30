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

export function hyperbrowserAdapterFactory(input: ConnectorFactoryInput): ConnectorAdapter | null {
  if (!input.available) return null;
  const { send, budget, contextKey } = input;
  return {
    provider: "hyperbrowser",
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
        "hyperbrowser",
        "search",
        text,
        maximum,
      ]);
      return paidCall(budget, key, "search", async () => {
        const payload = await send({
          operation: "search",
          method: "POST",
          path: "search",
          body: { query: text, limit: maximum },
        });
        return searchResults(payload, "hyperbrowser", maximum);
      });
    },
    async extract(url, options) {
      const key = cacheKey([contextKey, options?.contextKey, "hyperbrowser", "fetch", url]);
      return paidCall(budget, key, "fetch", async () => {
        const payload = await send({
          operation: "fetch",
          method: "POST",
          path: "fetch",
          body: { url },
        });
        const result = firstExtraction(payload, "hyperbrowser", url);
        if (!result) throw new Error("Hyperbrowser returned no page text.");
        return result;
      });
    },
    async usage() {
      const payload = await send({ operation: "usage", method: "GET", path: "usage" });
      return usageFrom(payload, "credit");
    },
  };
}
