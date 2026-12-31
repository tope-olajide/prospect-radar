import { redirect } from "next/navigation";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { WorkspaceShell } from "@/components/shell/workspace-shell";
import { requireStagingPageSession } from "@/lib/stage-session";
import { readStagingWorkspace } from "@/modules/auth/postgres";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const session = await requireStagingPageSession();
  const workspace = await readStagingWorkspace(getPostgresStagingPool(), session);
  if (!workspace) redirect("/login");
  return (
    <WorkspaceShell
      workspaceName={workspace.name}
      userEmail={workspace.email ?? workspace.username ?? "Workspace owner"}
    >
      {children}
    </WorkspaceShell>
  );
}