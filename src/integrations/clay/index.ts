import {
  cacheKey,
  cleanQuery,
  integerValue,
  paidCall,
  textValue,
  permittedUrl,
  searchResults,
  usageFrom,
  type ConnectorAdapter,
  type ConnectorFactoryInput,
  type ProviderSearchResult,
} from "@/integrations/connector";

const PUBLIC_BUSINESS_FIELDS = new Set([
  "id",
  "title",
  "name",
  "organization",
  "company",
  "companyName",
  "url",
  "link",
  "website",
  "domain",
  "description",
  "excerpt",
  "industry",
  "location",
  "employeeCount",
  "employeeRange",
  "founded",
  "publishedAt",
  "sourceUrl",
]);

export function clayAdapterFactory(input: ConnectorFactoryInput): ConnectorAdapter | null {
  if (!input.available) return null;
  const { send, budget, contextKey } = input;
  return {
    provider: "clay",
    async search(query, options) {
      const text = cleanQuery(query);
      const maximum = integerValue(
        typeof options === "number" ? options : options?.maxResults,
        1,
        10,
        5,
      );
      const key = cacheKey([
        contextKey,
        typeof options === "object" ? options?.contextKey : undefined,
        "clay",
        "search",
        text,
        maximum,
      ]);
      return paidCall(budget, key, "search", async () => {
        const payload = await send({
          operation: "search",
          method: "POST",
          path: "search",
          body: { query: text, limit: maximum, fields: [...PUBLIC_BUSINESS_FIELDS] },
        });
        const raw = Array.isArray(payload)
          ? payload
          : payload && typeof payload === "object" && Array.isArray((payload as Record<string, unknown>).results)
            ? ((payload as Record<string, unknown>).results as unknown[])
            : payload && typeof payload === "object" && Array.isArray((payload as Record<string, unknown>).data)
              ? ((payload as Record<string, unknown>).data as unknown[])
              : [];
        const sanitized: Array<Record<string, unknown>> = raw.flatMap(
          (entry): Array<Record<string, unknown>> => {
            if (!entry || typeof entry !== "object") return [];
            const record = Object.fromEntries(
              Object.entries(entry as Record<string, unknown>).filter(([key]) => PUBLIC_BUSINESS_FIELDS.has(key)),
            );
            const sourceUrl = permittedUrl(record.url ?? record.website ?? record.sourceUrl);
            if (!sourceUrl) return [];
            return [
              {
                ...record,
                url: sourceUrl,
                title: textValue(record.title ?? record.name ?? record.company, 300),
                description: textValue(record.description, 1600),
              },
            ];
          },
        );
        const results: ProviderSearchResult[] = searchResults(
          { results: sanitized },
          "clay",
          maximum,
        ).map((result) => {
          const entry = sanitized.find((item) => item.url === result.url) ?? {};
          const location = textValue(entry.location, 200) || null;
          const organization = textValue(entry.organization ?? entry.company, 200) || null;
          return { ...result, location, organization };
        });
        return results;
      });
    },
    async usage() {
      const payload = await send({ operation: "balance", method: "GET", path: "balance" });
      return usageFrom(payload, "credit");
    },
  };
}
