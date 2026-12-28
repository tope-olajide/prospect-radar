import { describe, it, expect } from "vitest";
import { geonodeFactory } from "@/integrations/geonode";
import { hyperbrowserFactory } from "@/integrations/hyperbrowser";

describe("specialist search", () => {
  it("geonode", async () => {
    const a = geonodeFactory(true, 5)!;
    expect((await a.search("q"))[0].source).toBe("geonode");
  });
  it("hyperbrowser", async () => {
    const a = hyperbrowserFactory(true, 5)!;
    expect((await a.search("q"))[0].source).toBe("hyperbrowser");
  });
});
