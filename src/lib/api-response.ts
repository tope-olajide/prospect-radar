import crypto from "node:crypto";
import { NextResponse } from "next/server";

export function apiJson<T>(data: T, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function apiError(
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>,
) {
  return NextResponse.json(
    { error: { code, message, requestId: crypto.randomUUID(), ...extra } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}
