import Link from "next/link";
import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { DocumentWorkbench } from "@/components/workspace/document-workbench";
import { listWorkspaceDocuments, listWorkspaceOpportunities } from "@/modules/workspace/postgres";

export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  const session = await requireStagingPageSession();
  const pool = getPostgresStagingPool();
  const [documents, opportunities] = await Promise.all([
    listWorkspaceDocuments(pool, session),
    listWorkspaceOpportunities(pool, session),
  ]);

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Approval queue</p>
          <h1>Approve before anything leaves the desk</h1>
          <p>
            Review the exact revision in front of you. Approval is recorded against that
            revision and its history. If a document is edited afterwards, the new revision
            must be approved again.
          </p>
        </div>
        <div className="fd-page-actions">
          <Link className="btn" href="/workspace/preparation">Open preparation</Link>
        </div>
      </header>
      <DocumentWorkbench
        initialDocuments={documents}
        opportunities={opportunities.map((opportunity) => ({
          id: opportunity.id,
          title: opportunity.title,
          organization: opportunity.organization,
        }))}
        mode="approvals"
      />
    </div>
  );
}
