import type { NotificationCadence } from "@/modules/notifications/schedule";

export type OutboxPurpose = "verification" | "alert" | "digest" | "test";
export type OutboxStatus =
  | "scheduled"
  | "queued"
  | "sending"
  | "accepted"
  | "delivered"
  | "failed"
  | "suppressed"
  | "unknown"
  | "canceled";

export interface NotificationItemPayload {
  itemId?: string;
  title: string;
  trackIds: string[];
  trackTypes: string[];
  matchReasons: string[];
  source: {
    provider: string;
    url: string;
    availability: string;
    uncertainty: string;
  };
  score: number;
  opportunityId: string;
}

export type FrozenPayload =
  | {
      version: 1;
      kind: "verification";
      addressHash: string;
      token: string;
    }
  | {
      version: 1;
      kind: "alert";
      addressHash: string;
      item: NotificationItemPayload;
      unsubscribeToken: string;
    }
  | {
      version: 1;
      kind: "digest";
      addressHash: string;
      items: NotificationItemPayload[];
      unsubscribeToken: string;
    }
  | {
      version: 1;
      kind: "test";
      addressHash: string;
    };

export type AddressStatus = "unset" | "pending" | "verified";

export interface NotificationSettings {
  workspaceId: string;
  email: string | null;
  addressHash: string | null;
  addressStatus: AddressStatus;
  verifiedAt: string | null;
  consent: boolean;
  consentAt: string | null;
  trackIds: string[];
  minFit: number;
  exclusions: string[];
  cadence: NotificationCadence;
  timezone: string;
  suppressed: boolean;
  suppressionReason: string | null;
  lastDigestAt: string | null;
  nextDigestAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export class NotificationValidationError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "NotificationValidationError";
  }
}
