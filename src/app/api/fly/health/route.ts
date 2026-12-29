import { NextResponse } from "next/server";
import { getFlyRuntimeHealth, loadFlyRuntimeFromEnv } from "@/integrations/fly/runtime";

export async function GET() {
  const config = loadFlyRuntimeFromEnv();
  const response = NextResponse.json(getFlyRuntimeHealth(config));
  response.headers.set("Cache-Control", "no-store");
  return response;
}
