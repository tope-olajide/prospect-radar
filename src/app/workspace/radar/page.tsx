import { requireWorkspacePage } from "@/lib/workspace-page";
import { RadarClient } from "./radar-client";

export const dynamic = "force-dynamic";

export default async function RadarPage() {
  await requireWorkspacePage();
  return <RadarClient />;
}
