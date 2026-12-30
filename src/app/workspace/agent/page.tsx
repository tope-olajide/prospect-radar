import { requireWorkspacePage } from "@/lib/workspace-page";
import { getDatabase } from "@/lib/db";
import { listRuns } from "@/jobs/store";
import { AgentWorkspace } from "@/components/agent/agent-workspace";
import { RunReceiptLinks } from "@/components/runtime/run-receipt-links";
import { ActivityClient } from "./activity-client";

export const dynamic = "force-dynamic";

export default async function WorkspaceAgentPage() {
  const session = await requireWorkspacePage();
  const runs = listRuns(getDatabase().sqlite, session.workspaceId, 5);
  return (
    <div className="page-stack">
      <AgentWorkspace />
      <RunReceiptLinks runs={runs} />
      <ActivityClient />
    </div>
  );
}
