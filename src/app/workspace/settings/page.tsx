import { redirect } from "next/navigation";
import {
  isPostgresStagingDiscoveryEnabled,
  isPostgresStagingScheduledDiscoveryEnabled,
} from "@/db/postgres/config";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { isStageAuthEmailAdapterConfigured } from "@/modules/auth/email-delivery";
import { geminiLiveEnabled, geminiStagingEnabled } from "@/modules/gemini/runtime";
import {
  boxWorkspaceAccessMode,
  listStagingBoxConnections,
} from "@/modules/box/postgres";
import {
  readStagingWorkspace,
  type StagingWorkspace,
} from "@/modules/auth/postgres";
import { requireStagingPageSession } from "@/lib/stage-session";
import { IntegrationOwnership } from "./integration-ownership";
import { WorkspaceSettings } from "./workspace-settings";

export const dynamic = "force-dynamic";

export default async function StagingWorkspacePage() {
  const session = await requireStagingPageSession();
  const workspace: StagingWorkspace | null = await readStagingWorkspace(
    getPostgresStagingPool(),
    session,
  );
  if (!workspace) redirect("/login");

  const boxAccessMode = boxWorkspaceAccessMode(session.workspaceId);
  const boxConnections =
    boxAccessMode === "personal_oauth" || boxAccessMode === "trusted_connector"
      ? await listStagingBoxConnections(getPostgresStagingPool(), session)
      : [];

  return (
    <div className="page-stack">
        <header className="page-header">
          <div>
            <p className="eyebrow">Prospect Radar</p>
            <h1>Workspace settings</h1>
            <p>Change the display name of the one workspace this account owns.</p>
          </div>
        </header>

        <p className="small">
          <a href="/workspace/profile">Open profile and tracks</a> ·{" "}
          <a href="/workspace/records">Inspect imported records</a>
        </p>

        <WorkspaceSettings
          initialWorkspace={workspace}
          accountIdentifier={workspace.email ?? workspace.username ?? "Operator account"}
        />

        <IntegrationOwnership
          discoveryEnabled={
            isPostgresStagingDiscoveryEnabled() ||
            isPostgresStagingScheduledDiscoveryEnabled()
          }
          geminiEnabled={geminiStagingEnabled()}
          geminiLiveEnabled={geminiLiveEnabled()}
          emailConfigured={isStageAuthEmailAdapterConfigured()}
          boxAccessMode={boxAccessMode}
          boxConnected={boxConnections.some((connection) => connection.status === "connected")}
        />

        <section className="panel">
          <div className="panel-body stack-sm">
            <h2 style={{ margin: 0 }}>What this workspace includes</h2>
            <p className="small muted" style={{ margin: 0 }}>
              Your account owns a private workspace with a profile, facts and provenance,
              saved onboarding progress and discovery tracks stored in PostgreSQL.
              Evidence, opportunities, documents, jobs, provider policy, usage and outbox
              state are stored in PostgreSQL. Sign-in, session revocation, profile
              editing, discovery jobs and schedules are available in this workspace.
              The services used to run these features are provided by Prospect Radar;
              optional personal connections are authorized by you.
            </p>
          </div>
        </section>
    </div>
  );
}
