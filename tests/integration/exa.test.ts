import { describe, it, expect } from "vitest";
import { exaAdapterFactory } from "@/integrations/exa";

describe("exa", () => {
  it("I47.1 - adapter with budget", async () => {
    const adapter = await exaAdapterFactory(true, 10);
    expect(adapter).not.toBeNull();
  });
  it("I47.2 - no adapter without budget", async () => {
    expect(await exaAdapterFactory(true, 0)).toBeNull();
  });
  it("I47.3", async () => {
    const adapter = await exaAdapterFactory(true, 5);
    const results = await adapter!.search("react", 10);
    expect(results[0].title).toBe("react");
  });
});
