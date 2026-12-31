import { requireWorkspacePage } from "@/lib/workspace-page";
import { RadarWorkspace } from "./radar-workspace";

export const dynamic = "force-dynamic";

export default async function RadarPage() {
  await requireWorkspacePage();
  return <RadarWorkspace />;
}
