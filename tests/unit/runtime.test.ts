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

  it("allows durable paths under an explicit root and rejects unsafe forms", () => {
    expect(isDurablePath("/home/sprite/prospect-radar/data", "/home/sprite")).toBe(true);
    expect(isDurablePath("/home/sprite", "/home/sprite")).toBe(false);
    expect(isDurablePath("/home/sprite/../etc", "/home/sprite")).toBe(false);
    expect(isDurablePath("/home/sprites/prospect-radar", "/home/sprite")).toBe(false);
    expect(isDurablePath("home/sprite/prospect-radar", "/home/sprite")).toBe(false);
    expect(isDurablePath("/data/prospect-radar/", "/data")).toBe(false);
    expect(isDurablePath("C:\\Users\\owner\\prospect-radar\\data", "C:\\Users\\owner")).toBe(true);
    expect(isDurablePath("C:\\Users\\owner2\\prospect-radar", "C:\\Users\\owner")).toBe(false);
  });
});
