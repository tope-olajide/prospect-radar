import { randomBytes } from "node:crypto";
import { adminGuard, adminJson, adminSecureForRequest } from "@/lib/admin-http";
import { setAdminCsrfCookie } from "@/lib/admin-session";

export async function GET(request: Request) {
  const unavailable = adminGuard();
  if (unavailable) return unavailable;
  const csrfToken = randomBytes(32).toString("hex");
  const response = adminJson({ csrfToken });
  setAdminCsrfCookie(response, csrfToken, adminSecureForRequest(request));
  return response;
}
