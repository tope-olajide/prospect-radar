import { describe, it, expect } from "vitest";
import { validateProviderSettings, sortProviders } from "@/modules/discovery/settings";

describe("provider settings", () => {
  it("provider settings", () => {
    expect(validateProviderSettings({ provider:"exa", priority:1, enabled:true, freeOnly:true, verified:false })).toContain("Provider must be verified before enabling");
    const sorted = sortProviders([
      { provider:"b", priority:2, enabled:true, freeOnly:true, verified:true },
      { provider:"a", priority:1, enabled:true, freeOnly:true, verified:true },
    ]);
    expect(sorted[0].provider).toBe("a");
  });
});
