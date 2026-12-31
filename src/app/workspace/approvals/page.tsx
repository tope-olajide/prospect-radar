import { requireWorkspacePage } from "@/lib/workspace-page";
import { getDatabase } from "@/lib/db";
import { listAgentRuns } from "@/agent/runtime";
import { ApprovalCenter, type ApprovalDocument, type ApprovalRun } from "./approval-center";

export const dynamic = "force-dynamic";

type ApprovalDocumentRow = {
  id: string;
  action: string;
  destination: string;
  revision: number;
  approved_at: string;
  approved_by: string;
  source: string;
  document_type: string;
  opportunity_id: string | null;
  opportunity_title: string | null;
  organization: string | null;
  content_excerpt: string;
};

export default async function WorkspaceApprovalsPage({
  searchParams,
}: {
  searchParams: Promise<{ run?: string }>;
}) {
  const session = await requireWorkspacePage();
  const { run: initialRunId = "" } = await searchParams;
  const sqlite = getDatabase().sqlite;

  const runs: ApprovalRun[] = listAgentRuns(sqlite, session.workspaceId, 50).map((run) => ({
    id: run.id,
    status: run.status,
    statusDetail: run.statusDetail,
    instruction: run.instruction,
    trackIds: run.trackIds,
    plan: run.plan,
    budget: run.budget,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
    finishedAt: run.finishedAt,
    result: run.result,
  }));

  const documentRows = sqlite
    .prepare(
      `SELECT da.id, da.action, da.destination, da.revision, da.approved_at, da.approved_by, da.source,
              gd.type AS document_type, gd.opportunity_id, gd.content AS content_excerpt,
              o.title AS opportunity_title, o.organization
       FROM document_approvals da
       JOIN generated_documents gd ON gd.id = da.document_id AND gd.workspace_id = da.workspace_id
       LEFT JOIN opportunities o ON o.id = gd.opportunity_id AND o.workspace_id = da.workspace_id
       WHERE da.workspace_id = ?
       ORDER BY da.approved_at DESC
       LIMIT 50`,
    )
    .all(session.workspaceId) as ApprovalDocumentRow[];

  const documents: ApprovalDocument[] = documentRows.map((row) => ({
    id: row.id,
    action: row.action,
    destination: row.destination,
    revision: row.revision,
    approvedAt: row.approved_at,
    approvedBy: row.approved_by,
    source: row.source,
    documentType: row.document_type,
    opportunityId: row.opportunity_id,
    opportunityTitle: row.opportunity_title,
    organization: row.organization,
    contentExcerpt: row.content_excerpt,
  }));

  return <ApprovalCenter runs={runs} documents={documents} initialRunId={initialRunId} />;
}
