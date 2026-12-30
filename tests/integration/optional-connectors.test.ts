import { describe, it, expect, vi } from "vitest";
import { linkupAdapterFactory } from "@/integrations/linkup";
import { browserbaseAdapterFactory } from "@/integrations/browserbase";
import { clayAdapterFactory } from "@/integrations/clay";
import { NO_BUDGET, ProviderError, type GatewayRequest } from "@/integrations/provider-types";

describe("optional specialist connectors", () => {
  it("maps Linkup search and fetch to fixed operations", async () => {
    const calls: GatewayRequest[] = [];
    const send = vi.fn(async (request: GatewayRequest) => {
      calls.push(request);
      return request.operation === "search"
        ? { results: [{ title: "RFP", url: "https://opportunity.example/rfp", content: "Design brief." }] }
        : { text: "Original project brief." };
    });
    const adapter = linkupAdapterFactory({ available: true, send, budget: NO_BUDGET })!;
    expect((await adapter.search("design RFP"))[0].url).toBe("https://opportunity.example/rfp");
    expect((await adapter.extract!("https://opportunity.example/rfp")).text).toContain("Original project brief");
    expect(calls.map((call) => call.operation)).toEqual(["search", "fetch"]);
  });

  it("releases a Browserbase session in a finally path after a fetch failure", async () => {
    const calls: GatewayRequest[] = [];
    const send = vi.fn(async (request: GatewayRequest) => {
      calls.push(request);
      if (request.operation === "session") {
        const body = request.body as { action: string };
        return body.action === "create" ? { id: "session-1" } : { released: true };
      }
      throw new Error("Live session fetch failed.");
    });
    const adapter = browserbaseAdapterFactory({ available: true, send, budget: NO_BUDGET })!;
    await expect(adapter.session!("https://opportunity.example/page")).rejects.toThrow(/fetch failed/i);
    const release = calls.find(
      (call) =>
        call.operation === "session" &&
        (call.body as { action?: string } | undefined)?.action === "release",
    );
    expect(release).toBeTruthy();
    expect(JSON.stringify(calls)).not.toContain("wss://");
  });

  it("restricts Clay output to public business fields with source URLs", async () => {
    const send = vi.fn(async () => ({
      results: [
        {
          name: "Example Studio",
          organization: "Example Studio",
          website: "https://example.studio",
          location: "Lagos",
          description: "Independent design studio.",
          email: "private@example.studio",
          phone: "+100000000",
          contactName: "Private Person",
        },
        { name: "No source", organization: "No source" },
      ],
    }));
    const adapter = clayAdapterFactory({ available: true, send, budget: NO_BUDGET })!;
    const results = await adapter.search("design studios", { maxResults: 10 });
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      url: "https://example.studio/",
      organization: "Example Studio",
      location: "Lagos",
      provider: "clay",
    });
    expect(JSON.stringify(results)).not.toContain("private@example.studio");
    expect(JSON.stringify(results)).not.toContain("Private Person");
    expect(adapter.extract).toBeUndefined();
  });

  it("fails before calling a provider when the free allowance is exhausted", async () => {
    const send = vi.fn();
    const budget = {
      reserve: vi.fn(async () => {
        throw new ProviderError("BUDGET_EXHAUSTED", "Free allowance is exhausted.");
      }),
      reconcile: vi.fn(),
    };
    const adapter = linkupAdapterFactory({ available: true, send, budget })!;
    await expect(adapter.search("query")).rejects.toMatchObject({ code: "BUDGET_EXHAUSTED" });
    expect(send).not.toHaveBeenCalled();
  });

  it("does not construct optional adapters for disabled providers", () => {
    expect(linkupAdapterFactory({ available: false, send: vi.fn(), budget: NO_BUDGET })).toBeNull();
    expect(browserbaseAdapterFactory({ available: false, send: vi.fn(), budget: NO_BUDGET })).toBeNull();
    expect(clayAdapterFactory({ available: false, send: vi.fn(), budget: NO_BUDGET })).toBeNull();
  });
});
