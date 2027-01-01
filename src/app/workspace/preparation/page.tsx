import { getPostgresStagingPool } from "@/db/postgres/pool";
import { requireStagingPageSession } from "@/lib/stage-session";
import { DocumentWorkbench } from "@/components/workspace/document-workbench";
import { listWorkspaceDocuments, listWorkspaceOpportunities } from "@/modules/workspace/postgres";

export const dynamic = "force-dynamic";

export default async function PreparationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireStagingPageSession();
  const params = await searchParams;
  const initialOpportunityId =
    typeof params.opportunity === "string" ? params.opportunity : undefined;
  const pool = getPostgresStagingPool();
  const [documents, opportunities] = await Promise.all([
    listWorkspaceDocuments(pool, session),
    listWorkspaceOpportunities(pool, session),
  ]);

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Preparation studio</p>
          <h1>Build the right document, from facts you can defend</h1>
          <p>
            Draft from confirmed evidence, revise the narrative, and save a revision before
            taking it to the approval queue. Nothing leaves your workspace approved by default.
          </p>
        </div>
      </header>
      <DocumentWorkbench
        initialDocuments={documents}
        opportunities={opportunities.map((opportunity) => ({
          id: opportunity.id,
          title: opportunity.title,
          organization: opportunity.organization,
        }))}
        mode="preparation"
        initialOpportunityId={initialOpportunityId}
      />
    </div>
  );
}
