import { describe, it, expect } from "vitest";
import { tavilyFactory } from "@/integrations/tavily";
import { firecrawlFactory } from "@/integrations/firecrawl";

describe("search extract", () => {
  it("tavily", async () => {
    const a = tavilyFactory(true, 5)!;
    expect((await a.search("q"))[0].source).toBe("tavily");
  });
  it("firecrawl", async () => {
    const a = firecrawlFactory(true, 5)!;
    expect((await a.search("q"))[0].source).toBe("firecrawl");
  });
});
