import {
  cacheKey,
  cleanQuery,
  firstExtraction,
  integerValue,
  mappedUrls,
  paidCall,
  searchResults,
  type ConnectorAdapter,
  type ConnectorFactoryInput,
} from "@/integrations/connector";

export function geonodeAdapterFactory(input: ConnectorFactoryInput): ConnectorAdapter | null {
  if (!input.available) return null;
  const { send, budget, contextKey } = input;
  return {
    provider: "geonode",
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
        "geonode",
        "search",
        text,
        maximum,
      ]);
      return paidCall(budget, key, "search", async () => {
        const payload = await send({
          operation: "search",
          method: "POST",
          path: "search",
          body: { query: text, maxResults: maximum },
        });
        return searchResults(payload, "geonode", maximum);
      });
    },
    async extract(url, options) {
      const key = cacheKey([contextKey, options?.contextKey, "geonode", "extract", url]);
      return paidCall(budget, key, "extract", async () => {
        const payload = await send({
          operation: "extract",
          method: "POST",
          path: "extract",
          body: { url, formats: ["markdown"] },
        });
        const result = firstExtraction(payload, "geonode", url);
        if (!result) throw new Error("Geonode returned no page text.");
        return result;
      });
    },
    async map(url, options) {
      const limit = integerValue(options?.limit, 1, 50, 20);
      const key = cacheKey([contextKey, "geonode", "map", url, limit]);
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
  };
}
