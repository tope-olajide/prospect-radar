import Link from "next/link";
import { redirect } from "next/navigation";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import {
  readStagingWorkspace,
  type StagingWorkspace,
} from "@/modules/auth/postgres";
import { requireStagingPageSession } from "@/lib/stage-session";
import { WorkspaceSettings } from "./workspace-settings";

export const dynamic = "force-dynamic";

export default async function StagingWorkspacePage() {
  const session = await requireStagingPageSession();
  const workspace: StagingWorkspace | null = await readStagingWorkspace(
    getPostgresStagingPool(),
    session,
  );
  if (!workspace) redirect("/login");

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Prospect Radar</p>
          <h1>Workspace settings</h1>
          <p>Manage the name of your private workspace and your account details.</p>
        </div>
        <div className="fd-page-actions">
          <Link className="btn" href="/workspace/profile">Your profile</Link>
          <Link className="btn" href="/workspace/growth">Opportunity preferences</Link>
        </div>
      </header>

      <WorkspaceSettings
        initialWorkspace={workspace}
        accountIdentifier={workspace.email ?? workspace.username ?? "Operator account"}
      />
    </div>
  );
}
