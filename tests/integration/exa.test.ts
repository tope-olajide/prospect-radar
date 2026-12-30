import { describe, it, expect } from "vitest";
import { exaAdapterFactory } from "@/integrations/exa";
import { NO_BUDGET } from "@/integrations/provider-types";

const send = async () => ({
  results: [{ id: "1", title: "React role", url: "https://jobs.example/1", text: "React work" }],
});

describe("exa", () => {
  it("requires an available connection", () => {
    expect(exaAdapterFactory({ available: false, send, budget: NO_BUDGET })).toBeNull();
  });

  it("returns provider results only when they contain a real source", async () => {
    const adapter = exaAdapterFactory({ available: true, send, budget: NO_BUDGET })!;
    const results = await adapter.search("react", { maxResults: 10 });
    expect(results[0]).toMatchObject({ title: "React role", url: "https://jobs.example/1" });
  });
});
