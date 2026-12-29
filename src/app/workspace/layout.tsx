import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { validateSession } from "@/modules/auth";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const token = cookieStore.get("pr_session")?.value;
  const { sqlite } = getDatabase();
  const session = token ? validateSession(sqlite, token) : null;
  if (!session) {
    redirect("/login");
  }
  return <>{children}</>;
}
