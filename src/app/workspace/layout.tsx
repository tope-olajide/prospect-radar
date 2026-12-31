import { WorkspaceShell } from "@/components/shell/workspace-shell";
import { getDatabase } from "@/lib/db";
import { requireWorkspacePage } from "@/lib/workspace-page";
import { listRuns } from "@/jobs/store";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const session = await requireWorkspacePage();
  const { sqlite } = getDatabase();
  const row = sqlite.prepare("SELECT name FROM workspaces WHERE id = ?").get(session.workspaceId) as
    | { name: string }
    | undefined;
  const latestRun = listRuns(sqlite, session.workspaceId, 1)[0] ?? null;

  return (
    <WorkspaceShell
      workspaceName={row?.name ?? "Workspace"}
      latestRun={latestRun ? { status: latestRun.status, updatedAt: latestRun.updatedAt } : null}
    >
      {children}
    </WorkspaceShell>
  );
}
