import { describe, it, expect } from "vitest";
import {
  SafeHttpError,
  isPublicIp,
  safeFetchDetailed,
  validateUrl,
  type SafeHttpTransport,
} from "@/lib/safe-http";

function response(status: number, body: string | Uint8Array, headers: Record<string, string> = {}) {
  return { status, body, headers };
}

describe("safe http", () => {
  it("rejects private IPv4 and IPv6 literals and disallowed schemes", () => {
    expect(validateUrl("http://localhost:3000/x", ["http"])).toBeNull();
    expect(validateUrl("http://127.0.0.1/x", ["http"])).toBeNull();
    expect(validateUrl("http://10.0.0.8/x", ["http"])).toBeNull();
    expect(validateUrl("http://169.254.169.254/latest/meta-data", ["http"])).toBeNull();
    expect(validateUrl("http://[::1]/x", ["http"])).toBeNull();
    expect(validateUrl("http://[fc00::1]/x", ["http"])).toBeNull();
    expect(validateUrl("http://[::ffff:127.0.0.1]/x", ["http"])).toBeNull();
    expect(validateUrl("file:///etc/passwd", ["http", "https"])).toBeNull();
    expect(validateUrl("https://example.com", ["http", "https"])).not.toBeNull();
    expect(isPublicIp("198.51.100.10")).toBe(false);
    expect(isPublicIp("93.184.216.34")).toBe(true);
  });

  it("rejects a mixed DNS answer instead of contacting a public address", async () => {
    let called = false;
    const transport: SafeHttpTransport = async () => {
      called = true;
      return response(200, "ok");
    };
    await expect(
      safeFetchDetailed(new URL("https://source.example/jobs"), {
        allowedSchemes: ["https"],
        maxBytes: 1024,
        resolve: async () => [
          { address: "93.184.216.34", family: 4 },
          { address: "10.0.0.5", family: 4 },
        ],
        transport,
      }),
    ).rejects.toMatchObject({ code: "BLOCKED_ADDRESS" });
    expect(called).toBe(false);
  });

  it("pins the checked address while preserving the source URL", async () => {
    let observed: { address: string; host: string; servername: string } | null = null;
    const transport: SafeHttpTransport = async (request) => {
      observed = {
        address: request.address.address,
        host: request.url.host,
        servername: request.url.hostname,
      };
      return response(200, "public result");
    };
    const result = await safeFetchDetailed(new URL("https://jobs.example/search?q=one"), {
      allowedSchemes: ["https"],
      maxBytes: 1024,
      resolve: async () => [{ address: "93.184.216.34", family: 4 }],
      transport,
    });
    expect(result.text).toBe("public result");
    expect(observed).toEqual({
      address: "93.184.216.34",
      host: "jobs.example",
      servername: "jobs.example",
    });
  });

  it("revalidates each redirect and blocks a private target", async () => {
    const seen: string[] = [];
    const transport: SafeHttpTransport = async (request) => {
      seen.push(request.url.host);
      if (request.url.host === "public.example") {
        return response(302, "", { location: "http://127.0.0.1/private" });
      }
      return response(200, "should not be reached");
    };
    await expect(
      safeFetchDetailed(new URL("https://public.example/start"), {
        allowedSchemes: ["http", "https"],
        maxBytes: 1024,
        resolve: async () => [{ address: "93.184.216.34", family: 4 }],
        transport,
      }),
    ).rejects.toMatchObject({ code: "BLOCKED_ADDRESS" });
    expect(seen).toEqual(["public.example"]);
  });

  it("drops credentials when a redirect changes origin", async () => {
    let forwardedAuthorization: string | undefined;
    const transport: SafeHttpTransport = async (request) => {
      if (request.url.host === "first.example") {
        return response(302, "", { location: "https://second.example/jobs" });
      }
      forwardedAuthorization = request.headers.Authorization;
      return response(200, "ok");
    };
    await safeFetchDetailed(new URL("https://first.example/start"), {
      allowedSchemes: ["https"],
      maxBytes: 1024,
      headers: { Authorization: "Bearer secret" },
      resolve: async () => [{ address: "93.184.216.34", family: 4 }],
      transport,
    });
    expect(forwardedAuthorization).toBeUndefined();
  });

  it("aborts an oversized stream and a timed out request", async () => {
    const oversized: SafeHttpTransport = async () => response(200, new Uint8Array(4096));
    await expect(
      safeFetchDetailed(new URL("https://source.example/jobs"), {
        allowedSchemes: ["https"],
        maxBytes: 100,
        resolve: async () => [{ address: "93.184.216.34", family: 4 }],
        transport: oversized,
      }),
    ).rejects.toMatchObject({ code: "RESPONSE_TOO_LARGE" });

    const stalled: SafeHttpTransport = (request) =>
      new Promise((_resolve, reject) => {
        request.signal.addEventListener("abort", () => reject(new Error("aborted")));
      });
    await expect(
      safeFetchDetailed(new URL("https://source.example/jobs"), {
        allowedSchemes: ["https"],
        maxBytes: 100,
        timeoutMs: 10,
        resolve: async () => [{ address: "93.184.216.34", family: 4 }],
        transport: stalled,
      }),
    ).rejects.toBeInstanceOf(SafeHttpError);
  });
});
