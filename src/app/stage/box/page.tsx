import { notFound, redirect } from "next/navigation";
import { isPostgresStagingEnabled } from "@/db/postgres/config";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { readStagingWorkspace } from "@/modules/auth/postgres";
import {
  BOX_SHARED_CONNECTOR_RESTRICTED_MESSAGE,
  boxStagingConfigured,
  boxStagingRestrictedForWorkspace,
  listStagingBoxConnections,
} from "@/modules/box/postgres";
import { BoxWorkbench } from "./box-workbench";

export const dynamic = "force-dynamic";

export default async function StagingBoxPage() {
  if (!isPostgresStagingEnabled()) notFound();
  const session = await requireStagingPageSession();
  const pool = getPostgresStagingPool();
  const workspace = await readStagingWorkspace(pool, session);
  if (!workspace) redirect("/stage/login");
  const restricted = boxStagingRestrictedForWorkspace(session.workspaceId);

  return (
    <main className="auth-page">
      <div className="page-stack" style={{ width: "min(100%, 62rem)" }}>
        <header className="page-header">
          <div>
            <p className="eyebrow">Prospect Radar</p>
            <h1>Box connections</h1>
            <p>
              Connect {workspace.name} to Box, choose the folders this workspace
              approves, and import evidence. Box credentials are not stored on this
              server; access stays limited to the folders the workspace approves.
            </p>
          </div>
          <div className="row">
            <a href="/stage/profile">Profile and tracks</a>
            <a href="/stage/records">Imported records</a>
          </div>
        </header>

        {session.role !== "owner" ? (
          <section className="panel">
            <div className="panel-body">
              <h2 style={{ marginTop: 0 }}>Owner access required</h2>
              <p className="small muted">
                Only the workspace owner can connect, change or disconnect Box.
              </p>
            </div>
          </section>
        ) : restricted ? (
          <section className="panel">
            <div className="panel-body stack-sm">
              <h2 style={{ marginTop: 0 }}>Box is not available for this workspace yet</h2>
              <p className="small muted" style={{ margin: 0 }}>
                {BOX_SHARED_CONNECTOR_RESTRICTED_MESSAGE}
              </p>
              <p className="small muted" style={{ margin: 0 }}>
                Connecting, browsing folders, importing files and uploading are disabled
                for this workspace. Public signup and all other features remain available.
              </p>
            </div>
          </section>
        ) : (
          <BoxWorkbench
            configured={boxStagingConfigured(session.workspaceId)}
            initialConnections={await listStagingBoxConnections(pool, session)}
          />
        )}
      </div>
    </main>
  );
}
