export type ProductionRouteDecision =
  | { type: "next" }
  | { type: "rewrite"; destination: string }
  | { type: "redirect"; destination: string }
  | { type: "not_found"; api: boolean };

function isPathOrChild(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(base + "/");
}

/**
 * Route decisions for the PostgreSQL production runtime. The PostgreSQL
 * customer experience lives under /stage and the main URL is rewritten onto
 * it. Legacy SQLite pages and APIs are never rendered in this mode so they
 * cannot read or serve production customer data.
 */
export function decidePostgresProductionRoute(
  pathname: string,
  search = "",
): ProductionRouteDecision {
  if (pathname === "/" || pathname === "/login") {
    return { type: "rewrite", destination: `/stage/login${search}` };
  }
  if (isPathOrChild(pathname, "/workspace")) {
    return { type: "redirect", destination: "/stage/workspace" };
  }
  if (isPathOrChild(pathname, "/stage")) return { type: "next" };
  if (isPathOrChild(pathname, "/admin")) return { type: "next" };
  if (pathname === "/api/health") return { type: "next" };
  if (isPathOrChild(pathname, "/api/stage")) return { type: "next" };
  if (isPathOrChild(pathname, "/api/admin")) return { type: "next" };
  return { type: "not_found", api: pathname.startsWith("/api/") };
}
