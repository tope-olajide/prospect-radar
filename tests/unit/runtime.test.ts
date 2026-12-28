import { describe, it, expect } from "vitest";
import { runtimeConfig, isDurablePath } from "@/lib/config";

describe("runtime", () => {
  it("I36.1 - durable Sprite configuration exposes a data directory", () => {
    expect(runtimeConfig.PROSPECT_RADAR_DATA_DIR.length).toBeGreaterThan(0);
    expect(isDurablePath(runtimeConfig.PROSPECT_RADAR_DATA_DIR)).toBe(true);
  });

  it("I36.2 - registered HTTP service exposes a positive port", () => {
    expect(runtimeConfig.PORT).toBeGreaterThan(0);
  });
});
