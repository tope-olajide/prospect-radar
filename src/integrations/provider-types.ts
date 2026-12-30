export interface GatewayRequest {
  operation: string;
  method: "GET" | "POST";
  path: string;
  query?: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
  idempotencyKey?: string;
}

export type GatewaySend = (request: GatewayRequest) => Promise<unknown>;

export interface BudgetGuard {
  reserve(key: string, operation: string, maximum: number): Promise<void> | void;
  reconcile(key: string, actual: number | null): Promise<void> | void;
}

export const NO_BUDGET: BudgetGuard = {
  reserve() {},
  reconcile() {},
};

export class ProviderError extends Error {
  constructor(
    public readonly code:
      | "PROVIDER_NOT_CONNECTED"
      | "OPERATION_NOT_ALLOWED"
      | "AUTHENTICATION_FAILED"
      | "RATE_LIMITED"
      | "BUDGET_EXHAUSTED"
      | "INVALID_RESPONSE"
      | "TIMEOUT"
      | "PROVIDER_UNAVAILABLE",
    message: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export interface SourceObservationDraft {
  provider: string;
  sourceUrl: string;
  canonicalUrl?: string;
  title: string;
  excerpt: string;
  observedAt: string;
  publishedAt?: string | null;
  externalId?: string | null;
  organization?: string | null;
  location?: string | null;
  workMode?: string | null;
  employmentType?: string | null;
  compensation?: unknown;
  applicationUrl?: string | null;
  primarySource?: boolean;
  description?: string;
  availability?: "open" | "closed" | "unknown";
  deadlineAt?: string | null;
  directRequest?: boolean;
}
