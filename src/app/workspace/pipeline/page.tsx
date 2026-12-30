import { PipelineWorkspace } from "@/components/pipeline/pipeline-workspace";
import { requireWorkspacePage } from "@/lib/workspace-page";

export const dynamic = "force-dynamic";

export default async function PipelinePage() {
  await requireWorkspacePage();
  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Pipeline</p>
          <h1>Move with evidence. Keep every outcome honest.</h1>
          <p>
            Career, Client, and Project opportunities follow their own stages. Confirm applied, contacted, and submitted
            outcomes with a real time and source, record interactions, and keep follow-ups respectful of do-not-contact.
          </p>
        </div>
      </header>
      <PipelineWorkspace />
    </div>
  );
}
