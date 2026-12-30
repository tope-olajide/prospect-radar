import { requireWorkspacePage } from "@/lib/workspace-page";
import { RadarClient } from "@/app/workspace/radar/radar-client";

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  await requireWorkspacePage();
  return <RadarClient trackType="project" />;
}
