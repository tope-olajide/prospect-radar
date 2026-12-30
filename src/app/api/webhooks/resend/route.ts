import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import {
  ingestResendWebhookEvent,
  parseResendWebhookEvent,
  verifyResendWebhookSignature,
} from "@/modules/resend/webhook";

export async function POST(request: Request) {
  const secret = process.env.PROSPECT_RADAR_RESEND_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ ok: false, code: "WEBHOOK_NOT_CONFIGURED" }, { status: 503 });
  }
  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > 1024 * 1024) {
    return NextResponse.json({ ok: false, code: "PAYLOAD_TOO_LARGE" }, { status: 413 });
  }
  const verified = verifyResendWebhookSignature({
    rawBody,
    headers: request.headers,
    secret,
  });
  if (!verified.ok) {
    return NextResponse.json({ ok: false, code: "INVALID_SIGNATURE" }, { status: 400 });
  }
  const event = parseResendWebhookEvent(rawBody, verified.eventId);
  if (!event) {
    return NextResponse.json({ ok: false, code: "INVALID_EVENT" }, { status: 400 });
  }
  const { sqlite } = getDatabase();
  const payloadHash = crypto.createHash("sha256").update(rawBody).digest("hex");
  const result = ingestResendWebhookEvent(sqlite, event, payloadHash);
  return NextResponse.json({ ok: true, outcome: result.outcome });
}
