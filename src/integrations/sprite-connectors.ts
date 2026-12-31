import {
  discoverConnector,
  validateOperation,
  type DiscoveredConnector,
} from "@/integrations/gateway";

/**
 * Runtime switch for deployments inside a Fly Sprite. When enabled and no
 * direct provider key is present, server code discovers the organization's
 * Sprites connector and calls its gateway. Provider credentials stay in the
 * Fly control plane and are injected by the gateway.
 */
export function spriteConnectorsEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.PROSPECT_RADAR_SPRITE_CONNECTORS_ENABLED === "true";
}

export type ConnectorDiscoverer = (name: string) => Promise<DiscoveredConnector>;

/**
 * Discover a connected connector that is allowlisted for the requested
 * operation. Returns null when connectors are unavailable, restricted or not
 * connected; callers must fail closed.
 */
export async function discoverSpriteConnector(
  name: string,
  operation: string,
  options: { discover?: ConnectorDiscoverer } = {},
): Promise<DiscoveredConnector | null> {
  let connector: DiscoveredConnector;
  try {
    connector = await (options.discover
      ? options.discover(name)
      : discoverConnector(name));
  } catch {
    return null;
  }
  if (
    connector.state !== "connected" ||
    !connector.baseUrl ||
    !validateOperation(connector, operation)
  ) {
    return null;
  }
  return connector;
}
