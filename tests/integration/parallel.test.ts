import { describe, it, expect } from "vitest";
import { parallelFactory } from "@/integrations/parallel";

describe("parallel", () => {
  it("parallel", async () => {
    const a = parallelFactory(true,5)!;
    expect((await a.search("q"))[0].source).toBe("parallel");
  });
});
