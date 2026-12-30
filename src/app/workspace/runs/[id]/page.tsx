import { notFound } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { requireWorkspacePage } from "@/lib/workspace-page";
import { getRunReceipt } from "@/modules/runs/receipts";
import { RunReceiptView } from "@/components/runtime/run-receipt";

export const dynamic = "force-dynamic";

export default async function RunReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireWorkspacePage();
  const { id } = await params;
  const receipt = getRunReceipt(getDatabase().sqlite, session.workspaceId, id);
  if (!receipt) notFound();
  return <RunReceiptView receipt={receipt} />;
}
