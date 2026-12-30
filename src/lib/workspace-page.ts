import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { validateSession } from "@/modules/auth";
import { safeWorkspacePath } from "@/lib/workspace-path";

export async function requireWorkspacePage() {
  const cookieStore = await cookies();
  const token = cookieStore.get("pr_session")?.value;
  const session = token ? validateSession(getDatabase().sqlite, token) : null;
  if (!session) {
    const path = safeWorkspacePath((await headers()).get("x-prospect-workspace-path"));
    redirect(`/login?next=${encodeURIComponent(path)}`);
  }
  return session;
}
