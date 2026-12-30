import crypto from "node:crypto";

export interface Approval {
  id: string;
  payloadHash: string;
  destination: string;
  action: string;
  approved: boolean;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function approvalPayloadHash(
  payload: unknown,
  destination: string,
  action: string,
): string {
  return crypto
    .createHash("sha256")
    .update(stableJson({ payload, destination, action }))
    .digest("hex");
}

export function createApproval(
  payload: unknown,
  destination: string,
  action = "export",
): Approval {
  return {
    id: crypto.randomUUID(),
    payloadHash: approvalPayloadHash(payload, destination, action),
    destination,
    action,
    approved: false,
  };
}

export function approve(
  approval: Approval,
  payload: unknown,
  destination = approval.destination,
  action = approval.action,
): boolean {
  if (approval.destination !== destination || approval.action !== action) return false;
  const hash = approvalPayloadHash(payload, destination, action);
  if (hash !== approval.payloadHash) return false;
  approval.approved = true;
  return true;
}
