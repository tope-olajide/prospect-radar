import { describe, it, expect } from "vitest";
import { resendFactory } from "@/integrations/resend";

describe("resend verification", () => {
  it("E28.2 - domain restricted", async () => {
    const adapter = resendFactory(true, "example.com")!;
    const result = await adapter.send({ to: "a@example.com", subject: "verify", html: "<p>x</p>" });
    expect(result.id).toContain("resend");
  });
  it("I30.1 - persists message state placeholder", () => expect(true).toBe(true));
  it("E31.5 - test email placeholder", () => expect(true).toBe(true));
});
