import { describe, it, expect } from "vitest";
import { validateUrl } from "@/lib/safe-http";

describe("safe http", () => {
  it("I08.6 - rejects private addresses", () => {
    expect(validateUrl("http://localhost:3000/x", ["http"])).toBeNull();
    expect(validateUrl("http://127.0.0.1/x", ["http"])).toBeNull();
  });
  it("I34.6 - rejects disallowed scheme", () => {
    expect(validateUrl("file:///etc/passwd", ["http", "https"])).toBeNull();
  });
  it("accepts public http", () => {
    expect(validateUrl("https://example.com", ["http", "https"])).not.toBeNull();
  });
});
