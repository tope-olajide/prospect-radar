import { describe, it, expect, vi } from "vitest";
import { geonodeAdapterFactory } from "@/integrations/geonode";
import { hyperbrowserAdapterFactory } from "@/integrations/hyperbrowser";
import { NO_BUDGET, type GatewayRequest } from "@/integrations/provider-types";

describe("specialist search connectors", () => {
  it("uses Geonode search, extract and map operations with bounded results", async () => {
    const calls: GatewayRequest[] = [];
    const send = vi.fn(async (request: GatewayRequest) => {
      calls.push(request);
      if (request.operation === "search") {
        return {
          data: [
            { title: "One", url: "https://evidence.example/one", description: "One" },
            { title: "Two", url: "https://evidence.example/two", description: "Two" },
          ],
        };
      }
      if (request.operation === "extract") return { content: "Original source text." };
      return { links: ["https://evidence.example/one"] };
    });
    const adapter = geonodeAdapterFactory({ available: true, send, budget: NO_BUDGET })!;
    expect(await adapter.search("project", { maxResults: 1 })).toHaveLength(1);
    expect((await adapter.extract!("https://evidence.example/one")).text).toContain("Original source text");
    expect(await adapter.map!("https://evidence.example", { limit: 1 })).toHaveLength(1);
    expect(calls.map((call) => call.operation)).toEqual(["search", "extract", "map"]);
  });

  it("uses fixed Hyperbrowser search and fetch operations", async () => {
    const calls: GatewayRequest[] = [];
    const send = vi.fn(async (request: GatewayRequest) => {
      calls.push(request);
      return request.operation === "search"
        ? { results: [{ title: "Result", url: "https://evidence.example/result" }] }
        : { markdown: "Original fetched text." };
    });
    const adapter = hyperbrowserAdapterFactory({ available: true, send, budget: NO_BUDGET })!;
    expect((await adapter.search("query"))[0].provider).toBe("hyperbrowser");
    expect((await adapter.extract!("https://evidence.example/result")).text).toContain("Original fetched text");
    expect(calls.map((call) => call.operation)).toEqual(["search", "fetch"]);
  });

  it("returns an explicit failure for malformed extracted content", async () => {
    const send = vi.fn(async () => ({ data: [{ content: "" }] }));
    const adapter = geonodeAdapterFactory({ available: true, send, budget: NO_BUDGET })!;
    await expect(adapter.extract!("https://evidence.example/empty")).rejects.toThrow(/no page text/i);
  });

  it("exposes no unsupported operations by default", () => {
    expect(
      hyperbrowserAdapterFactory({ available: true, send: vi.fn(), budget: NO_BUDGET })?.map,
    ).toBeUndefined();
  });
});
