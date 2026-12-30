import { normalizeEmailAddress } from "@/modules/notifications/address";

export interface ResendSenderConfig {
  configured: boolean;
  fromAddress: string | null;
  approvedDomain: string | null;
  idempotencyForwardingVerified: boolean;
  webhookConfigured: boolean;
  reason: string | null;
}

function enabled(value: string | undefined): boolean {
  return value === "1" || value?.toLowerCase() === "true";
}

export function getResendSenderConfig(): ResendSenderConfig {
  const fromAddress = normalizeEmailAddress(process.env.PROSPECT_RADAR_RESEND_FROM);
  const approvedDomain = process.env.PROSPECT_RADAR_RESEND_DOMAIN?.trim().toLowerCase() || null;
  const webhookConfigured = Boolean(process.env.PROSPECT_RADAR_RESEND_WEBHOOK_SECRET?.trim());
  const idempotencyForwardingVerified = enabled(process.env.PROSPECT_RADAR_RESEND_IDEMPOTENCY_VERIFIED);
  let reason: string | null = null;
  if (!fromAddress) {
    reason = "Set PROSPECT_RADAR_RESEND_FROM to an approved sender address.";
  } else if (!approvedDomain) {
    reason = "Set PROSPECT_RADAR_RESEND_DOMAIN to the approved sender domain.";
  } else {
    const domain = fromAddress.split("@")[1] ?? "";
    if (domain !== approvedDomain && !domain.endsWith(`.${approvedDomain}`)) {
      reason = "The configured sender is outside the approved sender domain.";
    }
  }
  return {
    configured: reason === null,
    fromAddress,
    approvedDomain,
    idempotencyForwardingVerified,
    webhookConfigured,
    reason,
  };
}

export function notificationAppOrigin(): string {
  const value = process.env.PROSPECT_RADAR_APP_URL?.trim();
  if (!value) return "http://localhost:3000";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "http://localhost:3000";
    return url.origin;
  } catch {
    return "http://localhost:3000";
  }
}
