import { SetupNotice } from "@/components/shell/setup-notice";
import { requireWorkspacePage } from "@/lib/workspace-page";

export default async function WorkspaceAgentPage() {
  await requireWorkspacePage();
  return (
    <SetupNotice
      eyebrow="Agent"
      title="Agent activity"
      description="Run timelines, checkpoints and pause controls are connected with the agent runtime slice."
    />
  );
}
