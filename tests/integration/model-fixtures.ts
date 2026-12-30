import type { DiscoveredConnector } from "@/integrations/gateway";

export function groundedConnector(): DiscoveredConnector {
  return {
    name: "gemini",
    state: "connected",
    allowedOperations: ["generate"],
    connectorId: "fake-gemini",
  };
}

export function modelJson(value: unknown): unknown {
  return {
    candidates: [
      {
        content: {
          parts: [{ text: JSON.stringify(value) }],
        },
      },
    ],
  };
}
