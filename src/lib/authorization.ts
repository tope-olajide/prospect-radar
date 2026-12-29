import { getDatabase } from "@/lib/db";
import { getSessionWorkspace } from "@/lib/session";
import type Database from "better-sqlite3";

export function resolveWorkspace(request: Request): { workspaceId: string; sqlite: Database.Database } | null {
  const { sqlite } = getDatabase();
  const session = getSessionWorkspace(request, sqlite);
  if (!session) return null;
  return { workspaceId: session.workspaceId, sqlite };
}

export function requireSession(request: Request): { workspaceId: string; sqlite: Database.Database } {
  const result = resolveWorkspace(request);
  if (!result) throw new Error("Unauthorized");
  return result;
}
