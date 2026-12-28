export type ConnectorState = "connected" | "setup" | "restricted" | "reauthorization" | "unavailable";

export interface ConnectorHealth {
  name: string;
  state: ConnectorState;
  reason?: string;
}

export function classifyConnector(input: {
  hasCredentials: boolean;
  reachable: boolean;
  allowedOperations: string[];
  requestedOperation?: string;
  tokenExpired?: boolean;
}): ConnectorState {
  if (!input.hasCredentials) return "setup";
  if (input.tokenExpired) return "reauthorization";
  if (!input.reachable) return "unavailable";
  if (input.requestedOperation && !input.allowedOperations.includes(input.requestedOperation)) return "restricted";
  return "connected";
}
