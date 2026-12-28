import { describe, it, expect } from "vitest";
import { discoverGateways, isOperationAllowed, redactGatewayUrl } from "@/integrations/gateway";
import { assertServerSideGatewayAccess } from "@/integrations/policies";

describe("gateway", () => {
  it("I07.2 - gateway credentials remain server side", () => {
    expect(() => assertServerSideGatewayAccess("client")).toThrow();
    assertServerSideGatewayAccess("server");
  });

  it("I07.4 - restricted connector stops unsupported operation", () => {
    const routes = discoverGateways({
      CONNECTOR_BOX_URL: "http://box-gateway",
      CONNECTOR_BOX_OPS: "list,read",
    });
    expect(routes).toHaveLength(1);
    expect(isOperationAllowed(routes[0], "list")).toBe(true);
    expect(isOperationAllowed(routes[0], "delete")).toBe(false);
    const redacted = redactGatewayUrl(routes[0]);
    expect(redacted.baseUrl).toBe("[redacted]");
  });
});
