import { describe, it, expect } from "vitest";
import { runtimeConfig } from "@/lib/config";

describe("runtime", () => {
  it("exposes a writable data directory setting for generated secrets", () => {
    expect(runtimeConfig.PROSPECT_RADAR_DATA_DIR.length).toBeGreaterThan(0);
  });

  it("registered HTTP service exposes a positive port", () => {
    expect(runtimeConfig.PORT).toBeGreaterThan(0);
  });
});
