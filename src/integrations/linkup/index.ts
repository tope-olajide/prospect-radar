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

export function linkupAdapterFactory(input: ConnectorFactoryInput): ConnectorAdapter | null {
  if (!input.available) return null;
  const { send, budget, contextKey } = input;
  return {
    provider: "linkup",
    async search(query, options) {
      const text = cleanQuery(query);
      const maximum = integerValue(
        typeof options === "number" ? options : options?.maxResults,
        1,
        15,
        5,
      );
      const key = cacheKey([
        contextKey,
        typeof options === "object" ? options?.contextKey : undefined,
        "linkup",
        "search",
        text,
        maximum,
      ]);
      return paidCall(budget, key, "search", async () => {
        const payload = await send({
          operation: "search",
          method: "POST",
          path: "search",
          body: { q: text, depth: "standard", outputType: "searchResults", maxResults: maximum },
        });
        return searchResults(payload, "linkup", maximum);
      });
    },
    async extract(url, options) {
      const key = cacheKey([contextKey, options?.contextKey, "linkup", "fetch", url]);
      return paidCall(budget, key, "fetch", async () => {
        const payload = await send({
          operation: "fetch",
          method: "POST",
          path: "fetch",
          body: { url },
        });
        const result = firstExtraction(payload, "linkup", url);
        if (!result) throw new Error("Linkup returned no page text.");
        return result;
      });
    },
    async usage() {
      const payload = await send({ operation: "balance", method: "GET", path: "balance" });
      return usageFrom(payload, "credit");
    },
  };
}
