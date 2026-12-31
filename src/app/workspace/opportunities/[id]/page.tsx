import { requireWorkspacePage } from "@/lib/workspace-page";
import { OpportunityDetail } from "./opportunity-detail";

export const dynamic = "force-dynamic";

export default async function OpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  await requireWorkspacePage();
  const { id } = await params;
  return <OpportunityDetail id={id} />;
}
