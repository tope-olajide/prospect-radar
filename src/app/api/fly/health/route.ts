import { NextResponse } from "next/server";
import { getFlyRuntimeHealth, loadFlyRuntimeFromEnv } from "@/integrations/fly/runtime";

export async function GET() {
  const config = loadFlyRuntimeFromEnv();
  return NextResponse.json(getFlyRuntimeHealth(config));
}
