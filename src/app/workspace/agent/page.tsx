import { requireWorkspacePage } from "@/lib/workspace-page";
import { AgentWorkspace } from "@/components/agent/agent-workspace";
import { ActivityClient } from "./activity-client";

export const dynamic = "force-dynamic";

export default async function WorkspaceAgentPage() {
  await requireWorkspacePage();
  return (
    <div className="page-stack">
      <AgentWorkspace />
      <ActivityClient />
    </div>
  );
}
