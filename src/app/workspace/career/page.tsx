import { requireWorkspacePage } from "@/lib/workspace-page";
import { RadarWorkspace } from "@/app/workspace/radar/radar-workspace";

export const dynamic = "force-dynamic";

export default async function CareerPage() {
  await requireWorkspacePage();
  return <RadarWorkspace trackType="career" />;
}
