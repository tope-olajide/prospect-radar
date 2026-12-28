export function assertServerSideGatewayAccess(context: "server" | "client"): void {
  if (context !== "server") {
    throw new Error("Gateway access is server-side only");
  }
}
