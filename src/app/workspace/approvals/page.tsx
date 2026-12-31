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
            Review the latest revision of each prepared document. Approval is recorded against
            the document and can be checked again after a reload.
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
