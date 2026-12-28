export interface DispatchResult { sent: boolean; idempotencyKey: string; }

export function dispatchWithIdempotency(key: string, available: boolean): DispatchResult {
  if (!available) return { sent: false, idempotencyKey: key };
  return { sent: true, idempotencyKey: key };
}
