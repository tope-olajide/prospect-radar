import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db";
import { resolveWorkspace } from "@/lib/authorization";
import { getConnectorHealth } from "@/integrations/gateway";

export async function GET(request: Request) {
  const resolved = resolveWorkspace(request);
  if (!resolved) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const connectors = await getConnectorHealth();
  return NextResponse.json({ connectors });
}
