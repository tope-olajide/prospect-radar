import { NextResponse } from "next/server";
import crypto from "node:crypto";

export async function GET() {
  const token = crypto.randomBytes(16).toString("hex");
  const response = NextResponse.json({ csrfToken: token });
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set("pr_csrf", token, { httpOnly: false, sameSite: "lax", path: "/" });
  return response;
}
