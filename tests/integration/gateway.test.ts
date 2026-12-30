import { describe, it, expect } from "vitest";
import * as gateway from "@/integrations/gateway";
import { assertServerSideGatewayAccess } from "@/integrations/policies";

// Realistic Fly `sprite-env connectors find <name>` fixtures.
const boxConnectedFixture = {
  query: "box",
  match: "connected",
  connector: {
    id: "conn-box-1",
    provider: "box",
    display_name: "Box",
    gateway_base_url: "https://box-gw.example/v1/gateway/box/conn-box-1",
    access_reason: "",
    manage_url: "",
    setup_url: "",
    usage_snippet: "GET /v1/gateway/box/conn-box-1/files",
  },
  candidates: [],
  next_step: "Use the Box connector routes from the connector usage snippet.",
};

const boxRestrictedFixture = {
  query: "box",
  match: "restricted",
  connector: {
    id: "conn-box-1",
    provider: "box",
    display_name: "Box",
    gateway_base_url: "",
    access_reason: "Requires organization admin approval",
    manage_url: "https://fly.io/manage/connectors/box",
  },
  candidates: [],
  next_step: "Ask an organization admin to grant access.",
};

const tavilyAvailableFixture = {
  query: "tavily",
  match: "available",
  connector: {
    id: "conn-tavily-1",
    provider: "tavily",
    display_name: "Tavily",
    gateway_base_url: "",
    setup_url: "https://tavily.com/setup",
  },
  candidates: [],
  next_step: "Set up the Tavily provider from the dashboard.",
};

const noneFixture = {
  query: "box",
  match: "none",
  connector: null,
  candidates: [],
  next_step: "Try the service hostname or URL.",
};

const unsupportedFixture = {
  query: "box",
  match: "unsupported",
  connector: null,
  candidates: [],
  next_step: "The service is not a supported connector.",
};

function fixtureJson(fixture: unknown): string {
  return JSON.stringify(fixture);
}

describe("gateway", () => {
  describe("server-side access (I07.2)", () => {
    it("I07.2 - gateway credentials remain server side", () => {
      expect(() => assertServerSideGatewayAccess("client")).toThrow();
      assertServerSideGatewayAccess("server");
    });
  });

  describe("Fly response fixtures", () => {
    it("parses a connected match and the nested connector gateway_base_url", () => {
      const result = gateway.parseConnectorDiscovery(
        "box",
        fixtureJson(boxConnectedFixture),
      );
      expect(result.state).toBe("connected");
      expect(result.name).toBe("box");
      expect(result.baseUrl).toBe(
        "https://box-gw.example/v1/gateway/box/conn-box-1",
      );
      expect(result.provider).toBe("box");
      expect(result.displayName).toBe("Box");
      expect(result.connectorId).toBe("conn-box-1");
      expect(result.usageSnippet).toBe(
        "GET /v1/gateway/box/conn-box-1/files",
      );
      expect(result.allowedOperations).toEqual(gateway.OPERATION_MAP.box);
      expect(result.reason).toBeUndefined();
    });

    it("reads the state from the top-level match, not from a legacy state field", () => {
      const legacy = {
        query: "box",
        state: "connected",
        gateway_base_url: "https://box-gw.example",
      };
      const result = gateway.parseConnectorDiscovery(
        "box",
        fixtureJson(legacy),
      );
      expect(result.state).toBe("unavailable");
      expect(result.reason).toBe("malformed response");
    });

    it("parses a restricted match", () => {
      const result = gateway.parseConnectorDiscovery(
        "box",
        fixtureJson(boxRestrictedFixture),
      );
      expect(result.state).toBe("restricted");
      expect(result.baseUrl).toBeUndefined();
      expect(result.reason).toBe(
        "Requires organization admin approval",
      );
      expect(result.accessReason).toBe(
        "Requires organization admin approval",
      );
      expect(result.manageUrl).toBe(
        "https://fly.io/manage/connectors/box",
      );
      expect(result.allowedOperations).toEqual([]);
    });

    it("parses an available match as a setup state without a gateway URL", () => {
      const result = gateway.parseConnectorDiscovery(
        "tavily",
        fixtureJson(tavilyAvailableFixture),
      );
      expect(result.state).toBe("setup");
      expect(result.baseUrl).toBeUndefined();
      expect(result.setupUrl).toBe("https://tavily.com/setup");
      expect(result.reason).toBeTruthy();
    });

    it("parses a none match", () => {
      const result = gateway.parseConnectorDiscovery(
        "box",
        fixtureJson(noneFixture),
      );
      expect(result.state).toBe("setup");
      expect(result.baseUrl).toBeUndefined();
    });

    it("parses an unsupported match as unavailable", () => {
      const result = gateway.parseConnectorDiscovery(
        "box",
        fixtureJson(unsupportedFixture),
      );
      expect(result.state).toBe("unavailable");
    });

    it("rejects malformed responses", () => {
      expect(
        gateway.parseConnectorDiscovery("box", "not json"),
      ).toMatchObject({ state: "unavailable", reason: "malformed response" });
      expect(
        gateway.parseConnectorDiscovery("box", ""),
      ).toMatchObject({ reason: "malformed response" });
      expect(
        gateway.parseConnectorDiscovery("box", JSON.stringify({ query: "box" })),
      ).toMatchObject({ reason: "malformed response" });
      expect(
        gateway.parseConnectorDiscovery("box", JSON.stringify([1, 2])),
      ).toMatchObject({ reason: "malformed response" });
      expect(
        gateway.parseConnectorDiscovery("box", "null"),
      ).toMatchObject({ reason: "malformed response" });
      expect(
        gateway.parseConnectorDiscovery("box", 42),
      ).toMatchObject({ reason: "malformed response" });
    });
  });

  it("rejects a connected match without a connector", () => {
    const result = gateway.parseConnectorDiscovery(
      "box",
      fixtureJson({ query: "box", match: "connected", connector: null, candidates: [] }),
    );
    expect(result.state).toBe("unavailable");
    expect(result.reason).toBe("malformed response");
  });

  it("rejects a connected match without a gateway_base_url", () => {
    const result = gateway.parseConnectorDiscovery(
      "box",
      fixtureJson({
        query: "box",
        match: "connected",
        connector: { id: "conn-box-1", provider: "box", display_name: "Box" },
        candidates: [],
      }),
    );
    expect(result.state).toBe("unavailable");
    expect(result.reason).toBe("malformed response");
  });

  describe("rejections", () => {
    it("rejects unknown providers", () => {
      const result = gateway.parseConnectorDiscovery(
        "unknown",
        fixtureJson(boxConnectedFixture),
      );
      expect(result.state).toBe("unavailable");
      expect(result.reason).toBe("unknown provider");
      expect(result.allowedOperations).toEqual([]);
      // The nested connector provider must match the requested provider.
      const mismatch = {
        ...boxConnectedFixture,
        connector: {
          ...boxConnectedFixture.connector,
          provider: "exa",
        },
      };
      const result2 = gateway.parseConnectorDiscovery(
        "box",
        fixtureJson(mismatch),
      );
      expect(result2.reason).toBe("unknown provider");
    });

    it("rejects unsafe gateway URLs", () => {
      for (const url of [
        "//evil.example",
        "ftp://example.com/x",
        "javascript:alert(1)",
        "not a url",
      ]) {
        const fixture = {
          ...boxConnectedFixture,
          connector: {
            ...boxConnectedFixture.connector,
            gateway_base_url: url,
          },
        };
        const result = gateway.parseConnectorDiscovery(
          "box",
          fixtureJson(fixture),
        );
        expect(result.state).toBe("unavailable");
        expect(result.reason).toBe("unsafe gateway URL");
        expect(result.baseUrl).toBeUndefined();
      }
    });

    it("rejects protocol-relative paths, traversal, encoded traversal and non-absolute paths", () => {
      expect(gateway.isTrustedPath("/v1/gateway/box")).toBe(true);
      expect(gateway.isTrustedPath("//evil.example/x")).toBe(false);
      expect(gateway.isTrustedPath("/files/../secret")).toBe(false);
      expect(gateway.isTrustedPath("/files/%2e%2e/secret")).toBe(false);
      expect(gateway.isTrustedPath("/files/%2f..%2fsecret")).toBe(false);
      expect(gateway.isTrustedPath("relative/path")).toBe(false);
      const backslash = String.fromCharCode(92);
      expect(gateway.isTrustedPath("/a" + backslash + "b")).toBe(false);
      expect(gateway.isTrustedPath("/a b")).toBe(false);
    });
  });

  describe("fixed operation policies", () => {
    const designProviders = [
      "fly",
      "box",
      "exa",
      "serpapi",
      "firecrawl",
      "tavily",
      "geonode",
      "hyperbrowser",
      "linkup",
      "browserbase",
      "clay",
      "parallel",
      "resend",
      "gemini",
      "publicboards",
      "github",
    ];
    it("covers every provider in the design adapter table", () => {
      for (const provider of designProviders) {
        expect(Object.keys(gateway.OPERATION_MAP)).toContain(provider);
        expect(gateway.OPERATION_MAP[provider].length).toBeGreaterThan(0);
      }
    });
    it("allows only fixed operations and rejects unknown operations", () => {
      for (const provider of designProviders) {
        for (const op of gateway.OPERATION_MAP[provider]) {
          expect(
            gateway.isOperationAllowed(
              { allowedOperations: gateway.OPERATION_MAP[provider] },
              op,
            ),
          ).toBe(true);
        }
        expect(
          gateway.isOperationAllowed(
            { allowedOperations: gateway.OPERATION_MAP[provider] },
            "delete",
          ),
        ).toBe(false);
        const route: gateway.DiscoveredConnector = {
          name: provider,
          state: "connected",
          allowedOperations: gateway.OPERATION_MAP[provider],
        };
        expect(
          gateway.validateOperation(route, "delete"),
        ).toBe(false);
      }
    });
    it("I07.4 - restricted connector stops unsupported operation", () => {
      const restricted = gateway.parseConnectorDiscovery(
        "box",
        fixtureJson(boxRestrictedFixture),
      );
      expect(restricted.state).toBe("restricted");
      expect(restricted.allowedOperations).toEqual([]);
      expect(gateway.isOperationAllowed(restricted, "list")).toBe(false);
      expect(gateway.isOperationAllowed(restricted, "delete")).toBe(false);
      expect(gateway.validateOperation(restricted, "list")).toBe(false);
      // Fixed policies still reject operations outside the policy.
      const route: gateway.DiscoveredConnector = {
        name: "box",
        state: "connected",
        allowedOperations: gateway.OPERATION_MAP.box,
      };
      expect(gateway.isOperationAllowed(route, "list")).toBe(true);
      expect(gateway.isOperationAllowed(route, "delete")).toBe(false);
      expect(gateway.validateOperation(route, "delete")).toBe(false);
    });
  });

  describe("discovery transport", () => {
    it("builds the sprite-env find command arguments", () => {
      expect(gateway.spriteEnvFindArgs("box")).toEqual([
        "connectors",
        "find",
        "box",
      ]);
    });

    it("runs sprite-env connectors find <name> in the injected runner", async () => {
      const calls: string[][] = [];
      const runner = (args: string[]) => {
        calls.push(args);
        return fixtureJson(boxConnectedFixture);
      };
      const result = await gateway.discoverConnector("box", runner);
      expect(calls).toEqual([["connectors", "find", "box"]]);
      expect(result.state).toBe("connected");
      expect(result.baseUrl).toBe(
        "https://box-gw.example/v1/gateway/box/conn-box-1",
      );
    });

    it("rejects unknown providers without calling the runner", async () => {
      let called = false;
      const runner = () => {
        called = true;
        return "{}";
      };
      const result = await gateway.discoverConnector("unknown", runner);
      expect(called).toBe(false);
      expect(result.reason).toBe("unknown provider");
    });

    it("times out discovery", async () => {
      const runner = () => new Promise<string>(() => {});
      const result = await gateway.discoverConnector("box", {
        runner,
        timeoutMs: 20,
      });
      expect(result.state).toBe("unavailable");
      expect(result.reason).toBe("discovery timed out");
    });

    it("bounds discovery output", async () => {
      const runner = () => "x".repeat(gateway.MAX_DISCOVERY_BYTES + 1);
      const result = await gateway.discoverConnector("box", runner);
      expect(result.state).toBe("unavailable");
      expect(result.reason).toBe("response too large");
    });

    it("returns an unavailable result when the runner fails", async () => {
      const runner = () => {
        throw new Error("sprite-env missing");
      };
      const result = await gateway.discoverConnector("box", runner);
      expect(result.state).toBe("unavailable");
      expect(result.reason).toBe("discovery failed");
    });

    it("parses the restricted fixture through the transport", async () => {
      const result = await gateway.discoverConnector("box", () =>
        fixtureJson(boxRestrictedFixture),
      );
      expect(result.state).toBe("restricted");
      expect(result.reason).toBe(
        "Requires organization admin approval",
      );
    });

    it("connects discovery to the server-side operation policy", async () => {
      const result = await gateway.discoverConnector("box", () =>
        fixtureJson(boxConnectedFixture),
      );
      expect(result.state).toBe("connected");
      for (const op of gateway.OPERATION_MAP.box) {
        expect(gateway.validateOperation(result, op)).toBe(true);
      }
      expect(gateway.validateOperation(result, "delete")).toBe(false);
      expect(gateway.isOperationAllowed(result, "list")).toBe(true);
      expect(gateway.isOperationAllowed(result, "delete")).toBe(false);
    });
  });

  describe("legacy removal and redaction", () => {
    it("removes the legacy env-based discovery fallback", () => {
      expect(
        (gateway as Record<string, unknown>).discoverGateways,
      ).toBeUndefined();
    });

    it("redacts gateway URLs", () => {
      const connected = gateway.parseConnectorDiscovery(
        "box",
        fixtureJson(boxConnectedFixture),
      );
      expect(connected.baseUrl).toBe(
        "https://box-gw.example/v1/gateway/box/conn-box-1",
      );
      const redacted = gateway.redactConnector(connected);
      expect(redacted.baseUrl).toBe("[redacted]");
      const route = {
        name: "box",
        baseUrl: connected.baseUrl ?? "",
        allowedOperations: connected.allowedOperations,
      };
      expect(gateway.redactGatewayUrl(route).baseUrl).toBe("[redacted]");
    });

    it("keeps gateway access server side", () => {
      expect(() => assertServerSideGatewayAccess("client")).toThrow();
      assertServerSideGatewayAccess("server");
    });
  });

  describe("validateOperation rejections", () => {
    it("rejects unknown providers even when the caller supplies an operation list", () => {
      const route: gateway.DiscoveredConnector = {
        name: "unknown",
        state: "connected",
        allowedOperations: ["list"],
      };
      expect(gateway.validateOperation(route, "list")).toBe(false);
    });

    it("rejects routes without a connection state", () => {
      const route: gateway.ConnectorRoute = {
        name: "box",
        baseUrl: "https://box-gw.example/v1/gateway/box/conn-box-1",
        allowedOperations: gateway.OPERATION_MAP.box,
      };
      expect(gateway.validateOperation(route, "list")).toBe(false);
    });

    it("accepts a connected discovery result for an allowed operation", () => {
      const connected = gateway.parseConnectorDiscovery(
        "box",
        fixtureJson(boxConnectedFixture),
      );
      expect(gateway.validateOperation(connected, "list")).toBe(true);
    });

    it("rejects non-connected connectors even when the operation is listed", () => {
      const setupRoute: gateway.DiscoveredConnector = {
        name: "box",
        state: "setup",
        allowedOperations: ["list"],
      };
      expect(gateway.validateOperation(setupRoute, "list")).toBe(false);
      const restrictedRoute: gateway.DiscoveredConnector = {
        name: "box",
        state: "restricted",
        allowedOperations: [],
      };
      expect(gateway.validateOperation(restrictedRoute, "list")).toBe(false);
    });
  });

  describe("connector health integration", () => {
    it("maps a connected discovery result to a connected health entry", () => {
      const connected = gateway.parseConnectorDiscovery(
        "box",
        fixtureJson(boxConnectedFixture),
      );
      const health = gateway.toConnectorHealth(connected);
      expect(health.name).toBe("box");
      expect(health.state).toBe("connected");
    });

    it("maps a restricted discovery result to a restricted health entry", () => {
      const restricted = gateway.parseConnectorDiscovery(
        "box",
        fixtureJson(boxRestrictedFixture),
      );
      const health = gateway.toConnectorHealth(restricted);
      expect(health.state).toBe("restricted");
    });

    it("maps a none discovery result to a setup health entry", () => {
      const none = gateway.parseConnectorDiscovery(
        "box",
        fixtureJson(noneFixture),
      );
      const health = gateway.toConnectorHealth(none);
      expect(health.state).toBe("setup");
    });

    it("bounds discovery concurrency", async () => {
      let active = 0;
      let maxActive = 0;
      const runner = () =>
        new Promise<string>((resolve) => {
          active++;
          maxActive = Math.max(maxActive, active);
          setTimeout(() => {
            active--;
            resolve(fixtureJson(noneFixture));
          }, 10);
        });
      const health = await gateway.getConnectorHealth({ runner });
      expect(maxActive).toBeLessThanOrEqual(gateway.DISCOVERY_CONCURRENCY);
      expect(health).toHaveLength(Object.keys(gateway.OPERATION_MAP).length);
    });

    it("getConnectorHealth discovers every known provider through the transport", async () => {
      const calls: string[][] = [];
      const runner = (args: string[]) => {
        calls.push(args);
        if (args[2] === "box") {
          return fixtureJson(boxConnectedFixture);
        }
        return fixtureJson(noneFixture);
      };
      const health = await gateway.getConnectorHealth({ runner });
      const names = Object.keys(gateway.OPERATION_MAP);
      expect(health).toHaveLength(names.length);
      expect(calls.length).toBe(names.length);
      for (const name of names) {
        expect(calls.some((c) => c[2] === name)).toBe(true);
      }
      expect(health.find((h) => h.name === "box")?.state).toBe("connected");
      for (const h of health.filter((h) => h.name !== "box")) {
        expect(h.state).toBe("setup");
      }
    });

    it("discovers only the requested providers for readiness", async () => {
      const calls: string[][] = [];
      const runner = (args: string[]) => {
        calls.push(args);
        return fixtureJson(noneFixture);
      };
      const health = await gateway.getConnectorHealth({
        runner,
        providers: ["box", "tavily", "gemini", "github"],
      });
      expect(health.map((entry) => entry.name)).toEqual(["box", "tavily", "gemini", "github"]);
      expect(calls).toHaveLength(4);
    });
  });

});

