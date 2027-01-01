import { redirect } from "next/navigation";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { readStagingWorkspace } from "@/modules/auth/postgres";
import {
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
            <h1>Box</h1>
            <p>
              Box is optional. Connect it when you want to bring documents into{" "}
              {workspace.name}&apos;s evidence. You choose the folders and files Prospect
              Radar can read. Access is read-only.
            </p>
          </div>
          <div className="row">
            <a href="/workspace/evidence">Evidence</a>
            <a href="/workspace/profile">Profile</a>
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
                You can still add evidence and profile details yourself. Box will appear
                here when a connection is available for {workspace.name}.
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
