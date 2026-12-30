import { describe, it, expect } from "vitest";
import { resendFactory } from "@/integrations/resend";
import type { GatewayRequest } from "@/integrations/provider-types";
import { ProviderError } from "@/integrations/provider-types";

const approved = {
  available: true,
  domain: "example.com",
  fromAddress: "alerts@example.com",
};

describe("resend adapter", () => {
  it("requires an approved sender and a valid provider response id", async () => {
    expect(resendFactory({ ...approved, available: false, send: async () => ({ id: "x" }) })).toBeNull();
    expect(
      resendFactory({
        ...approved,
        domain: "other.example",
        send: async () => ({ id: "re_1" }),
      }),
    ).toBeNull();

    const requests: GatewayRequest[] = [];
    const adapter = resendFactory({
      ...approved,
      send: async (request) => {
        requests.push(request);
        return { id: "re_real_looking" };
      },
    })!;
    const result = await adapter.send({
      to: "owner@example.com",
      subject: "Hello",
      text: "Plain text",
      html: "<p>Hello</p>",
      idempotencyKey: "alert:item-1",
    });
    expect(result.id).toBe("re_real_looking");
    expect(requests[0]).toMatchObject({
      operation: "send",
      method: "POST",
      path: "emails",
      idempotencyKey: "alert:item-1",
    });
    expect(requests[0].body).toMatchObject({
      from: "alerts@example.com",
      to: ["owner@example.com"],
    });
  });

  it("does not fabricate an id when the gateway response is invalid", async () => {
    const adapter = resendFactory({ ...approved, send: async () => ({}) })!;
    await expect(
      adapter.send({
        to: "owner@example.com",
        subject: "Hello",
        text: "Plain text",
        html: "<p>Hello</p>",
        idempotencyKey: "alert:item-2",
      }),
    ).rejects.toBeInstanceOf(ProviderError);
  });

  it("reserves and reconciles a billable request under the budget guard", async () => {
    const calls: string[] = [];
    const adapter = resendFactory({
      ...approved,
      budget: {
        reserve(key) {
          calls.push(`reserve:${key}`);
        },
        reconcile(key, actual) {
          calls.push(`reconcile:${key}:${actual}`);
        },
      },
      send: async () => ({ id: "re_budgeted" }),
    })!;
    await adapter.send({
      to: "owner@example.com",
      subject: "Hello",
      text: "Plain text",
      html: "<p>Hello</p>",
      idempotencyKey: "test:item-1",
    });
    expect(calls[0]).toBe("reserve:resend:test:item-1");
    expect(calls[1]).toBe("reconcile:resend:test:item-1:1");
  });
});
