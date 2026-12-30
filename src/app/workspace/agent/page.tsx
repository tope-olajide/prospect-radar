import { requireWorkspacePage } from "@/lib/workspace-page";
import { ActivityClient } from "./activity-client";

export const dynamic = "force-dynamic";

export default async function WorkspaceAgentPage() {
  await requireWorkspacePage();
  return <ActivityClient />;
}
