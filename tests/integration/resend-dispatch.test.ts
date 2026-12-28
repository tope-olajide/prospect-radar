import { describe, it, expect } from "vitest";
import { dispatchWithIdempotency } from "@/modules/resend/dispatch";

describe("resend dispatch", () => {
  it("I30.1 - idempotency", () => {
    const r = dispatchWithIdempotency("key-1", true);
    expect(r.sent).toBe(true);
    expect(r.idempotencyKey).toBe("key-1");
  });
});
