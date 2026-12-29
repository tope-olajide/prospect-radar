import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { validateSession } from "@/modules/auth";
import { getDatabase } from "@/lib/db";

export default async function WorkspacePage() {
  const cookieStore = await cookies();
  const token = cookieStore.get("pr_session")?.value;
  const { sqlite } = getDatabase();
  const session = token ? validateSession(sqlite, token) : null;
  if (!session) redirect("/login");
  return (
    <main>
      <h1>Workspace</h1>
      <p>Workspace ID: {session.workspaceId}</p>
      <form action="/api/auth/logout" method="post">
        <input type="hidden" name="csrfToken" value={cookieStore.get("pr_csrf")?.value ?? ""} />
        <button type="submit">Log out</button>
      </form>
    </main>
  );
}
