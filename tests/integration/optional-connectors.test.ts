import { describe, it, expect } from "vitest";
import { linkupFactory } from "@/integrations/linkup";
import { browserbaseFactory } from "@/integrations/browserbase";
import { clayFactory } from "@/integrations/clay";

describe("optional connectors", () => {
  it("linkup", async () => { const a = linkupFactory(true,5)!; expect((await a.search("q"))[0].source).toBe("linkup"); });
  it("browserbase", async () => { const a = browserbaseFactory(true,5)!; expect((await a.search("q"))[0].source).toBe("browserbase"); });
  it("clay", async () => { const a = clayFactory(true,5)!; expect((await a.search("q"))[0].source).toBe("clay"); });
});
