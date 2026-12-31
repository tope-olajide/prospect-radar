import { TRUSTED_PROXY } from "@/lib/config";

export function getCookieValue(request: Request, name: string): string | null {
  const cookie = request.headers.get("cookie");
  if (!cookie) return null;
  for (const part of cookie.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    if (trimmed.slice(0, index).trim() === name) return trimmed.slice(index + 1);
  }
  return null;
}

export function sessionCookieOptions(request: Request): {
  httpOnly: boolean;
  sameSite: "lax";
  path: string;
  secure: boolean;
} {
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const secure =
    request.url.startsWith("https://") ||
    forwardedProto === "https" ||
    (forwardedProto ?? "").split(",").map((value) => value.trim()).includes("https");
  return { httpOnly: true, sameSite: "lax", path: "/", secure };
}

export function validateSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const hosts = new Set<string>();
  try {
    hosts.add(new URL(request.url).host);
  } catch {
    return false;
  }
  const hostHeader = request.headers.get("host");
  if (hostHeader) hosts.add(hostHeader);
  if (TRUSTED_PROXY) {
    const forwarded = request.headers.get("x-forwarded-host");
    if (forwarded) {
      for (const host of forwarded.split(",")) hosts.add(host.trim());
    }
  }
  return hosts.has(originHost);
}

export function getClientIp(request: Request): string {
  if (!TRUSTED_PROXY) return "unknown";
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip") ?? "unknown";
}
