import { redirect } from "next/navigation";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { readStagingWorkspace } from "@/modules/auth/postgres";
import {
  BOX_SHARED_CONNECTOR_RESTRICTED_MESSAGE,
  boxStagingConfigured,
  boxWorkspaceAccessMode,
  listStagingBoxConnections,
} from "@/modules/box/postgres";
import { BoxWorkbench } from "./box-workbench";

export const dynamic = "force-dynamic";

export default async function StagingBoxPage() {
  const session = await requireStagingPageSession();
  const pool = getPostgresStagingPool();
  const workspace = await readStagingWorkspace(pool, session);
  if (!workspace) redirect("/login");
  const accessMode = boxWorkspaceAccessMode(session.workspaceId);
  const restricted = accessMode === "restricted";

  return (
    <div className="page-stack">
        <header className="page-header">
          <div>
            <p className="eyebrow">Prospect Radar</p>
            <h1>Box connections</h1>
            <p>
              Box is optional. Connect your own Box account only when you want Prospect
              Radar to read documents from it. Choose the folders {workspace.name} approves,
              and import only the files you select. Access is read-only.
            </p>
          </div>
          <div className="row">
            <a href="/workspace/profile">Profile and tracks</a>
            <a href="/workspace/records">Imported records</a>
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
              <h2 style={{ marginTop: 0 }}>Personal Box connections are not available yet</h2>
              <p className="small muted" style={{ margin: 0 }}>
                {BOX_SHARED_CONNECTOR_RESTRICTED_MESSAGE}
              </p>
              <p className="small muted" style={{ margin: 0 }}>
                The shared Box workspace is reserved for the operator&apos;s trusted workspace.
                Customer workspaces cannot use it. You can continue using manual profile and
                evidence entry, and connect your own Box account here once personal OAuth is
                enabled for this deployment.
              </p>
            </div>
          </section>
        ) : (
          <BoxWorkbench
            configured={boxStagingConfigured(session.workspaceId)}
            accessMode={accessMode}
            initialConnections={await listStagingBoxConnections(pool, session)}
          />
        )}
    </div>
  );
}
