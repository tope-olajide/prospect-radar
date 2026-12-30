import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  // Overwrite any client-supplied value before passing the path to the layout.
  headers.set("x-prospect-workspace-path", request.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: "/workspace/:path*",
};
