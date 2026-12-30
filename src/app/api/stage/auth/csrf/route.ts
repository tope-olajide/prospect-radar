import { randomBytes } from "node:crypto";
import { stageGuard, stageJson, secureForRequest } from "@/lib/stage-http";
import { setStageCsrfCookie } from "@/lib/stage-session";

export async function GET(request: Request) {
  const unavailable = stageGuard();
  if (unavailable) return unavailable;

  const csrfToken = randomBytes(32).toString("hex");
  const response = stageJson({ csrfToken });
  setStageCsrfCookie(response, csrfToken, secureForRequest(request));
  return response;
}
