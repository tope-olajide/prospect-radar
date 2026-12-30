import { requireWorkspacePage } from "@/lib/workspace-page";
import { RadarClient } from "@/app/workspace/radar/radar-client";

export const dynamic = "force-dynamic";

export default async function ClientPage() {
  await requireWorkspacePage();
  return <RadarClient trackType="client" />;
}
