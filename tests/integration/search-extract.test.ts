import { describe, it, expect, vi } from "vitest";
import { firecrawlAdapterFactory } from "@/integrations/firecrawl";
import { tavilyAdapterFactory } from "@/integrations/tavily";
import { NO_BUDGET, ProviderError, type GatewayRequest } from "@/integrations/provider-types";

function budgetSpy() {
  const reserve = vi.fn();
  const reconcile = vi.fn();
  return { reserve, reconcile };
}

describe("search and extraction connectors", () => {
  it("Firecrawl validates search result URLs, caps the limit and maps/scrapes through fixed operations", async () => {
    const calls: GatewayRequest[] = [];
    const budget = budgetSpy();
    const send = vi.fn(async (request: GatewayRequest) => {
      calls.push(request);
      if (request.operation === "search") {
        return {
          data: [
            { title: "Project one", url: "https://evidence.example/one", description: "A project brief." },
            { title: "Project two", url: "https://evidence.example/two", description: "Another brief." },
            { title: "Project three", url: "https://evidence.example/three", description: "A third brief." },
            { title: "Generated", url: "javascript:alert(1)", description: "Unsafe." },
          ],
        };
      }
      if (request.operation === "scrape") {
        return { data: { markdown: "# Original page", metadata: { title: "Original page" } } };
      }
      return { links: ["https://evidence.example/one", "https://evidence.example/two", "javascript:alert(1)"] };
    });
    const adapter = firecrawlAdapterFactory({ available: true, send, budget })!;

    const results = await adapter.search("published projects", { maxResults: 2 });
    expect(results).toHaveLength(2);
    expect(results.every((item) => item.url.startsWith("https://evidence.example/"))).toBe(true);
    expect(results.every((item) => item.provider === "firecrawl")).toBe(true);
    expect(calls[0]).toMatchObject({
      operation: "search",
      method: "POST",
      path: "search",
      body: { limit: 2 },
    });

    const extraction = await adapter.extract!("https://evidence.example/one");
    expect(extraction.text).toContain("Original page");
    const mapped = await adapter.map!("https://evidence.example", { limit: 2 });
    expect(mapped).toHaveLength(2);
    expect(budget.reserve).toHaveBeenCalledTimes(3);
    expect(budget.reconcile).toHaveBeenCalledTimes(3);
  });

  it("uses fixed Tavily operations and rejects a response without page text", async () => {
    const calls: GatewayRequest[] = [];
    const send = vi.fn(async (request: GatewayRequest) => {
      calls.push(request);
      if (request.operation === "search") {
        return { results: [{ title: "RFP", url: "https://procurement.example/rfp", content: "Design services." }] };
      }
      return { results: [{}] };
    });
    const adapter = tavilyAdapterFactory({ available: true, send, budget: NO_BUDGET })!;
    const results = await adapter.search("procurement", { maxResults: 1 });
    expect(results[0]).toMatchObject({ url: "https://procurement.example/rfp", provider: "tavily" });
    expect(calls[0]).toMatchObject({
      operation: "search",
      method: "POST",
      path: "search",
      body: { query: "procurement", max_results: 1, search_depth: "basic" },
    });
    await expect(adapter.extract!("https://procurement.example/rfp")).rejects.toThrow(/no page text/i);
    expect(calls[1]).toMatchObject({ operation: "extract", method: "POST", path: "extract" });
  });

  it("reports a denial without fabricating a source and returns the reservation", async () => {
    const budget = budgetSpy();
    const send = vi.fn(async () => {
      throw new ProviderError("RATE_LIMITED", "The gateway rate limit was reached.");
    });
    const adapter = firecrawlAdapterFactory({ available: true, send, budget })!;
    await expect(adapter.search("query")).rejects.toThrow(/rate limit/i);
    expect(budget.reserve).toHaveBeenCalledOnce();
    expect(budget.reconcile).toHaveBeenCalledWith(expect.any(String), null);
  });

  it("does not construct adapters without a usable connection", () => {
    expect(firecrawlAdapterFactory({ available: false, send: vi.fn(), budget: NO_BUDGET })).toBeNull();
    expect(tavilyAdapterFactory({ available: false, send: vi.fn(), budget: NO_BUDGET })).toBeNull();
  });
});
