import { WorkspaceShell } from "@/components/shell/workspace-shell";
import { getDatabase } from "@/lib/db";
import { requireWorkspacePage } from "@/lib/workspace-page";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const session = await requireWorkspacePage();
  const row = getDatabase()
    .sqlite.prepare("SELECT name FROM workspaces WHERE id = ?")
    .get(session.workspaceId) as { name: string } | undefined;

  return <WorkspaceShell workspaceName={row?.name ?? "Workspace"}>{children}</WorkspaceShell>;
}
