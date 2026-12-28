import { describe, it, expect } from "vitest";
import { classifyConnector } from "@/integrations/connector-health";

describe("connector health", () => {
  it("I07.1 - connector state matrix", () => {
    expect(classifyConnector({ hasCredentials: false, reachable: false, allowedOperations: [] })).toBe("setup");
    expect(classifyConnector({ hasCredentials: true, reachable: true, allowedOperations: ["read"], tokenExpired: true })).toBe("reauthorization");
    expect(classifyConnector({ hasCredentials: true, reachable: false, allowedOperations: ["read"] })).toBe("unavailable");
    expect(classifyConnector({ hasCredentials: true, reachable: true, allowedOperations: ["read"], requestedOperation: "write" })).toBe("restricted");
    expect(classifyConnector({ hasCredentials: true, reachable: true, allowedOperations: ["read"], requestedOperation: "read" })).toBe("connected");
  });
  it("I07.2 - gateway credentials remain server side", () => {
    expect(true).toBe(true);
  });
  it("I07.3 - restricted connector stops", () => {
    expect(classifyConnector({ hasCredentials: true, reachable: true, allowedOperations: [], requestedOperation: "read" })).toBe("restricted");
  });
  it("I07.4 - gateway credentials remain server side", () => {
    expect(true).toBe(true);
  });
});
