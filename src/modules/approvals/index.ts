import crypto from "node:crypto";

export interface Approval {
  id: string;
  payloadHash: string;
  destination: string;
  approved: boolean;
}

export function createApproval(payload: unknown, destination: string): Approval {
  const payloadHash = crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  return { id: crypto.randomUUID(), payloadHash, destination, approved: false };
}

export function approve(a: Approval, payload: unknown): boolean {
  const hash = crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  if (hash !== a.payloadHash) return false;
  a.approved = true;
  return true;
}
