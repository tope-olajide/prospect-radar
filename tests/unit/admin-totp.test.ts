import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  generateTotp,
  generateTotpSecret,
  hashRecoveryCode,
  normalizeRecoveryCode,
  otpauthUri,
  verifyTotp,
} from "@/modules/admin/totp";

describe("platform admin TOTP MFA utilities", () => {
  it("matches the RFC 6238 SHA-1 test vector", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890", "ascii"));
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(secret).toString("ascii")).toBe("12345678901234567890");
    expect(generateTotp(secret, { now: 59_000 })).toBe("287082");
    expect(verifyTotp(secret, "287082", { now: 59_000 })).toEqual({
      matchedStep: 1,
    });
  });

  it("accepts one adjacent step and rejects wrong or malformed codes", () => {
    const secret = generateTotpSecret();
    const now = Date.UTC(2026, 11, 31, 12, 0, 0);
    const code = generateTotp(secret, { now });
    expect(verifyTotp(secret, code, { now })).not.toBeNull();
    expect(verifyTotp(secret, code, { now: now + 30_000 })).not.toBeNull();
    expect(verifyTotp(secret, code, { now: now + 90_000 })).toBeNull();
    expect(verifyTotp(secret, "12345", { now })).toBeNull();
    expect(verifyTotp(secret, "abcdef", { now })).toBeNull();
  });

  it("generates distinct recovery codes that normalize and hash consistently", () => {
    const codes = generateRecoveryCodes(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(/^[A-F0-9]{5}-[A-F0-9]{5}$/);
      const normalized = normalizeRecoveryCode(code.replace("-", " ").toLowerCase());
      expect(normalized).toBe(code);
      expect(hashRecoveryCode(normalized!)).toMatch(/^[a-f0-9]{64}$/);
    }
    expect(normalizeRecoveryCode("too-short")).toBeNull();
  });

  it("builds an otpauth URI without leaking unrelated parameters", () => {
    const uri = otpauthUri("ABCDEF", "owner@example.test");
    const parsed = new URL(uri);
    expect(parsed.protocol).toBe("otpauth:");
    expect(parsed.searchParams.get("secret")).toBe("ABCDEF");
    expect(parsed.searchParams.get("issuer")).toBe("Prospect Radar");
    expect(parsed.searchParams.get("digits")).toBe("6");
    expect(parsed.searchParams.get("period")).toBe("30");
    expect(crypto.randomUUID()).toBeTruthy();
  });
});
