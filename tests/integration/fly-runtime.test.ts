import { describe, it, expect } from "vitest";
import { validateFlyRuntime } from "@/integrations/fly/runtime";

describe("fly runtime", () => {
  it("I36.1 - durable Sprite configuration requires a durable data directory", () => {
    expect(() =>
      validateFlyRuntime({ httpPort: 3000, durableDataDir: "/tmp/data" }),
    ).toThrow();
  });

  it("I36.2 - registered HTTP service requires a positive port", () => {
    expect(() =>
      validateFlyRuntime({ httpPort: 0, durableDataDir: "/data/prospect-radar" }),
    ).toThrow();
  });

  it("I36.5 - public service requires authentication", () => {
    expect(() =>
      validateFlyRuntime({
        httpPort: 3000,
        durableDataDir: "/data/prospect-radar",
        publicService: true,
        publicServiceAuthRequired: false,
      }),
    ).toThrow();
    const config = validateFlyRuntime({
      httpPort: 3000,
      durableDataDir: "/data/prospect-radar",
      publicService: true,
      publicServiceAuthRequired: true,
    });
    expect(config.publicServiceAuthRequired).toBe(true);
  });
});
