export interface ConnectorRoute {
  name: string;
  baseUrl: string;
  allowedOperations: string[];
}

export function discoverGateways(env: Record<string, string | undefined>): ConnectorRoute[] {
  const routes: ConnectorRoute[] = [];
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith("CONNECTOR_") && key.endsWith("_URL") && value) {
      const name = key.replace(/^CONNECTOR_/, "").replace(/_URL$/, "").toLowerCase();
      const opsKey = `CONNECTOR_${name.toUpperCase()}_OPS`;
      const ops = (env[opsKey] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      routes.push({ name, baseUrl: value, allowedOperations: ops });
    }
  }
  return routes;
}

export function isOperationAllowed(route: ConnectorRoute, operation: string): boolean {
  return route.allowedOperations.includes(operation);
}

export function redactGatewayUrl(route: ConnectorRoute): Omit<ConnectorRoute, "baseUrl"> & { baseUrl: "[redacted]" } {
  return { name: route.name, baseUrl: "[redacted]", allowedOperations: route.allowedOperations };
}
