import { NextResponse, type NextRequest } from "next/server";
import { decidePostgresProductionRoute } from "@/lib/production-routing";

const NO_STORE = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

function isPostgresRuntime(): boolean {
  return process.env.POSTGRES_STAGING_ENABLED === "true";
}

function withNoStore(response: NextResponse): NextResponse {
  for (const [key, value] of Object.entries(NO_STORE)) {
    response.headers.set(key, value);
  }
  return response;
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (isPostgresRuntime()) {
    const decision = decidePostgresProductionRoute(pathname, search);
    if (decision.type === "rewrite") {
      return withNoStore(
        NextResponse.rewrite(new URL(decision.destination, request.url)),
      );
    }
    if (decision.type === "redirect") {
      return withNoStore(
        NextResponse.redirect(new URL(decision.destination, request.url)),
      );
    }
    if (decision.type === "not_found") {
      return decision.api
        ? NextResponse.json({ error: "Not found" }, { status: 404, headers: NO_STORE })
        : new NextResponse("Not found", { status: 404, headers: NO_STORE });
    }
    return NextResponse.next();
  }

  const headers = new Headers(request.headers);
  // Overwrite any client-supplied value before passing the path to the layout.
  headers.set("x-prospect-workspace-path", pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|css|js|map|txt|woff2?)$).*)",
  ],
};
