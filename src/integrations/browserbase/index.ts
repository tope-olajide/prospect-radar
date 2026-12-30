import {
  cacheKey,
  cleanQuery,
  firstExtraction,
  integerValue,
  paidCall,
  searchResults,
  textValue,
  type ConnectorAdapter,
  type ConnectorFactoryInput,
} from "@/integrations/connector";

export function browserbaseAdapterFactory(input: ConnectorFactoryInput): ConnectorAdapter | null {
  if (!input.available) return null;
  const { send, budget, contextKey } = input;
  return {
    provider: "browserbase",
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
        "browserbase",
        "search",
        text,
        maximum,
      ]);
      return paidCall(budget, key, "search", async () => {
        const payload = await send({
          operation: "search",
          method: "POST",
          path: "search",
          body: { query: text, numResults: maximum },
        });
        return searchResults(payload, "browserbase", maximum);
      });
    },
    async extract(url, options) {
      const key = cacheKey([contextKey, options?.contextKey, "browserbase", "fetch", url]);
      return paidCall(budget, key, "fetch", async () => {
        const payload = await send({
          operation: "fetch",
          method: "POST",
          path: "fetch",
          body: { url },
        });
        const result = firstExtraction(payload, "browserbase", url);
        if (!result) throw new Error("Browserbase returned no page text.");
        return result;
      });
    },
    async session(url, options) {
      const key = cacheKey([contextKey, options?.contextKey, "browserbase", "session", url]);
      return paidCall(budget, key, "session", async () => {
        const created = await send({
          operation: "session",
          method: "POST",
          path: "session",
          body: {
            action: "create",
            url,
            timeoutMs: integerValue(options?.timeoutMs, 1_000, 60_000, 20_000),
          },
        });
        const record =
          created && typeof created === "object" ? (created as Record<string, unknown>) : {};
        const sessionId = textValue(record.id ?? record.sessionId, 200);
        if (!sessionId) throw new Error("Browserbase returned no session identifier.");
        try {
          const payload = await send({
            operation: "fetch",
            method: "POST",
            path: "fetch",
            body: { url, sessionId },
          });
          const result = firstExtraction(payload, "browserbase", url);
          if (!result) throw new Error("Browserbase returned no page text.");
          return result;
        } finally {
          try {
            await send({
              operation: "session",
              method: "POST",
              path: "session",
              body: { action: "release", id: sessionId },
            });
          } catch {
            // The timeout still bounds an unreleased session; never leak the raw error.
          }
        }
      });
    },
  };
}
