import {
  ProviderError,
  type BudgetGuard,
  type GatewaySend,
} from "@/integrations/provider-types";
import { normalizeEmailAddress } from "@/modules/notifications/address";

export interface ResendAdapter {
  send(email: {
    to: string;
    subject: string;
    text: string;
    html: string;
    idempotencyKey: string;
  }): Promise<{ id: string }>;
}

export interface ResendFactoryInput {
  available: boolean;
  domain: string;
  fromAddress: string;
  send: GatewaySend;
  budget?: BudgetGuard;
}

function responseId(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const value = payload as { id?: unknown; data?: { id?: unknown } };
  const id = value.id ?? value.data?.id;
  return typeof id === "string" && id.length > 0 && id.length <= 200 ? id : null;
}

export function resendFactory(input: ResendFactoryInput): ResendAdapter | null {
  if (!input.available) return null;
  const from = normalizeEmailAddress(input.fromAddress);
  const domain = input.domain.trim().toLowerCase();
  if (!from || !domain) return null;
  const fromDomain = from.split("@")[1] ?? "";
  if (fromDomain !== domain && !fromDomain.endsWith(`.${domain}`)) return null;
  const budget = input.budget ?? {
    reserve() {},
    reconcile() {},
  };
  return {
    async send(email) {
      const to = normalizeEmailAddress(email.to);
      if (!to) throw new ProviderError("INVALID_RESPONSE", "The recipient address is invalid.");
      if (!email.idempotencyKey || email.idempotencyKey.length > 200) {
        throw new ProviderError("INVALID_RESPONSE", "An idempotency key is required for email delivery.");
      }
      const budgetKey = `resend:${email.idempotencyKey}`;
      await budget.reserve(budgetKey, "send", 1);
      try {
        const payload = await input.send({
          operation: "send",
          method: "POST",
          path: "emails",
          idempotencyKey: email.idempotencyKey,
          body: {
            from,
            to: [to],
            subject: email.subject,
            text: email.text,
            html: email.html,
          },
        });
        const id = responseId(payload);
        if (!id) {
          await budget.reconcile(budgetKey, null);
          throw new ProviderError("INVALID_RESPONSE", "Resend returned an unexpected send response.");
        }
        await budget.reconcile(budgetKey, 1);
        return { id };
      } catch (error) {
        if (error instanceof ProviderError && error.code === "INVALID_RESPONSE") throw error;
        await budget.reconcile(budgetKey, null);
        throw error;
      }
    },
  };
}
