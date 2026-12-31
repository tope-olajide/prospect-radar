import { describe, expect, it } from "vitest";
import { validateSameOrigin } from "@/lib/request-security";

function requestWith(url: string, headers: Record<string, string>): Request {
  return new Request(url, { method: "POST", headers });
}

describe("validateSameOrigin", () => {
  it("accepts an origin that matches the reconstructed request URL", () => {
    const request = requestWith("http://localhost:3100/api/auth/login", {
      origin: "http://localhost:3100",
    });
    expect(validateSameOrigin(request)).toBe(true);
  });

  it("accepts an origin that matches the actual Host header", () => {
    const request = requestWith("http://localhost:3100/api/auth/login", {
      origin: "http://127.0.0.1:3100",
      host: "127.0.0.1:3100",
    });
    expect(validateSameOrigin(request)).toBe(true);
  });

  it("rejects a cross-origin request even when it supplies a host header", () => {
    const request = requestWith("http://localhost:3100/api/auth/login", {
      origin: "https://evil.example",
      host: "127.0.0.1:3100",
    });
    expect(validateSameOrigin(request)).toBe(false);
  });

  it("rejects a request with no Origin header", () => {
    const request = requestWith("http://localhost:3100/api/auth/login", {});
    expect(validateSameOrigin(request)).toBe(false);
  });
});
