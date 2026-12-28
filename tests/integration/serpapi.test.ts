import { describe, it, expect } from "vitest";
import { serpApiAdapterFactory } from "@/integrations/serpapi";

describe("serpapi", () => {
  it("I48.1", async () => {
    const adapter = serpApiAdapterFactory(true, 5)!;
    const jobs = await adapter.search("react", 10);
    expect(jobs[0].title).toBe("react");
  });
  it("I48.4 redaction", () => {
    const adapter = serpApiAdapterFactory(true, 5)!;
    expect(adapter.redactCredentials("q=1")).toBe("q=1");
  });
});
