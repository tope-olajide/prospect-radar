import { describe, it, expect, vi } from "vitest";
import { parallelAdapterFactory } from "@/integrations/parallel";
import { NO_BUDGET, type GatewayRequest } from "@/integrations/provider-types";

describe("Parallel connector", () => {
  it("uses one-shot search and extraction with a bounded result count", async () => {
    const calls: GatewayRequest[] = [];
    const send = vi.fn(async (request: GatewayRequest) => {
      calls.push(request);
      return request.operation === "search"
        ? {
            results: [
              { title: "One", url: "https://evidence.example/one" },
              { title: "Two", url: "https://evidence.example/two" },
            ],
          }
        : { text: "Extracted source text." };
    });
    const adapter = parallelAdapterFactory({ available: true, send, budget: NO_BUDGET })!;
    expect(await adapter.search("published projects", { maxResults: 1 })).toHaveLength(1);
    expect((await adapter.extract!("https://evidence.example/one")).text).toContain("Extracted source text");
    expect(calls[0]).toMatchObject({
      operation: "search",
      method: "POST",
      path: "search",
      body: { mode: "one-shot", max_results: 1 },
    });
    expect(calls[1]).toMatchObject({ operation: "extract", method: "POST", path: "extract" });
  });

  it("does not expose paid task or monitor routes", () => {
    const adapter = parallelAdapterFactory({ available: true, send: vi.fn(), budget: NO_BUDGET })!;
    expect("task" in adapter).toBe(false);
    expect("monitor" in adapter).toBe(false);
  });
});
