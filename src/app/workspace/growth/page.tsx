import { requireWorkspacePage } from "@/lib/workspace-page";
import { GrowthClient } from "./growth-client";

export const dynamic = "force-dynamic";

export default async function GrowthPage() {
  await requireWorkspacePage();
  return <GrowthClient />;
}
