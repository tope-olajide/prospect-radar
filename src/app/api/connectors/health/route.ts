import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDatabase } from "@/lib/db";
import { validateSession } from "@/modules/auth";
import { getConnectorHealth } from "@/integrations/gateway";

export async function GET() {
  const cookieStore = await cookies();
  const token = cookieStore.get("pr_session")?.value;
  const { sqlite } = getDatabase();
  const session = token ? validateSession(sqlite, token) : null;
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const connectors = await getConnectorHealth();
  return NextResponse.json({ connectors });
}
